/*
 * logger.c — voir logger.h.
 *
 * Écriture append-only via l'API FS mainline (fs.h) sur le montage
 * littlefs automatique (/log, NAND — voir app.overlay fstab).
 *
 * Le montage étant `automount`, on retrouve sa structure via
 * FS_FSTAB_ENTRY(DT_NODELABEL(log_fs)) (structure générée par le glue
 * littlefs, voir plus bas).
 *
 * File d'attente : k_msgq d'indices vers des tampons statiques
 * (pas d'allocation dynamique ; une trame par emplacement).
 */

#include "logger.h"

#include <string.h>
#include <zephyr/fs/fs.h>
#include <zephyr/logging/log.h>

#include "wire.h"

LOG_MODULE_REGISTER(logger, CONFIG_LOG_DEFAULT_LEVEL);

#define LOG_THREAD_STACK 1536
#define LOG_THREAD_PRIO 6 /* même niveau que stream_tx */
#define LOG_MSGQ_DEPTH 16
#define LOG_FRAME_MAX WIRE_MAX_FRAME

#if DT_NODE_EXISTS(DT_NODELABEL(log_fs))
/* Entrée fstab : la structure de montage est DÉFINIE par le glue
 * littlefs mainline (subsys/fs/littlefs_fs.c, DT_DRV_COMPAT
 * zephyr_fstab_littlefs, compilé sous CONFIG_FILE_SYSTEM_LITTLEFS=y).
 * Le symbole généré est z_fsmp_<identifiant-nœud> — d'où
 * DT_NODELABEL(log_fs) passé à FS_FSTAB_ENTRY (et non le label brut) ;
 * ce fichier n'en fournit que la déclaration extern. */
FS_FSTAB_DECLARE_ENTRY(DT_NODELABEL(log_fs));
#endif

static struct fs_file_t log_file;
static bool file_open;
static bool logging;
static uint64_t bytes_written;
static uint32_t dropped;

/* File de trames : tampons statiques + file d'indices. */
static uint8_t log_frames[LOG_MSGQ_DEPTH][LOG_FRAME_MAX];
static uint16_t log_frame_lens[LOG_MSGQ_DEPTH];
K_MSGQ_DEFINE(log_q, sizeof(uint16_t), LOG_MSGQ_DEPTH, 2);

static void logger_thread(void *p1, void *p2, void *p3)
{
	ARG_UNUSED(p1);
	ARG_UNUSED(p2);
	ARG_UNUSED(p3);

	while (true) {
		uint16_t idx;

		if (k_msgq_get(&log_q, &idx, K_FOREVER) != 0) {
			continue;
		}

		if (!file_open || !logging) {
			continue;
		}

		ssize_t wr = fs_write(&log_file, log_frames[idx], log_frame_lens[idx]);

		if (wr < 0 || (uint16_t)wr != log_frame_lens[idx]) {
			/* Erreur d'écriture : trame perdue, comptée. Le
			 * client resynchronisera par seq lors du
			 * téléchargement (LOG_CHUNK). */
			LOG_ERR("fs_write echoue (%d), trame perdue", (int)wr);
			dropped++;
		} else {
			bytes_written += (uint64_t)wr;
		}

		/* Libère l'emplacement pour réutilisation. */
		log_frame_lens[idx] = 0;
	}
}

K_THREAD_DEFINE(logger_tid, LOG_THREAD_STACK, logger_thread,
		NULL, NULL, NULL, LOG_THREAD_PRIO, 0, 0);

int logger_init(void)
{
#if DT_NODE_EXISTS(DT_NODELABEL(log_fs))
	int err;

	/* Montage automatique (propriété `automount` du nœud fstab,
	 * app.overlay) : réalisé au boot par le glue littlefs (SYS_INIT
	 * POST_KERNEL, avant main()). littlefs formate lui-même le
	 * support si le montage échoue (subsys/fs/littlefs_fs.c —
	 * lfs_format puis remontage). On se contente donc d'ouvrir le
	 * fichier de session : son échec signale un /log non monté. */
	fs_file_t_init(&log_file);

	/* Fichier de session : troncature à chaque démarrage (une session
	 * par cycle d'alimentation — à valider phase 4 : le client peut
	 * exiger la conservation via STOP_DOWNLOAD + rename).
	 * Flags FS_O_* mainline 4.x : FS_O_WRITE (et non FS_O_WRONLY). */
	err = fs_open(&log_file, CONFIG_MYOX_LOG_FILENAME,
		      FS_O_CREATE | FS_O_WRITE | FS_O_TRUNC);
	if (err != 0) {
		LOG_ERR("ouverture %s : %d (montage /log non effectif ?)",
			CONFIG_MYOX_LOG_FILENAME, err);
		return err;
	}

	file_open = true;
	logging = false; /* armé par logger_start() */

	LOG_INF("logging pret : %s", CONFIG_MYOX_LOG_FILENAME);

	return 0;
#else
	LOG_WRN("noeud fstab log_fs absent : logging desactive");
	return -ENODEV;
#endif
}

int logger_start(void)
{
	if (!file_open) {
		return -ENODEV;
	}

	logging = true;

	return 0;
}

int logger_stop(void)
{
	logging = false;

	if (file_open) {
		/* S'assurer que tout est sur NAND avant la coupure. */
		fs_sync(&log_file);
	}

	return 0;
}

int logger_push(const uint8_t *frame, uint16_t len)
{
	uint16_t idx;

	if (!logging || len > LOG_FRAME_MAX) {
		return -EINVAL;
	}

	/* Emplacement libre : on parcourt la file (profondeur ≤ 16).
	 * Alternative : table d'occupation — suffisant à cette échelle. */
	for (idx = 0; idx < LOG_MSGQ_DEPTH; idx++) {
		if (log_frame_lens[idx] == 0) {
			break;
		}
	}

	if (idx == LOG_MSGQ_DEPTH) {
		dropped++;
		return -ENOMSG;
	}

	memcpy(log_frames[idx], frame, len);
	log_frame_lens[idx] = len;

	if (k_msgq_put(&log_q, &idx, K_NO_WAIT) != 0) {
		log_frame_lens[idx] = 0;
		dropped++;
		return -ENOMSG;
	}

	return 0;
}

bool logger_active(void)
{
	return file_open && logging;
}

uint64_t logger_bytes_written(void)
{
	return bytes_written;
}

uint32_t logger_free_bytes(void)
{
#if DT_NODE_EXISTS(DT_NODELABEL(log_fs))
	struct fs_mount_t *mnt = &FS_FSTAB_ENTRY(DT_NODELABEL(log_fs));
	struct fs_statvfs sfs;

	/* API 4.5 : fs_statvfs prend un chemin, plus un point de montage. */
	if (!file_open || fs_statvfs(mnt->mnt_point, &sfs) != 0) {
		return 0;
	}

	return (uint32_t)(sfs.f_bfree * sfs.f_frsize);
#else
	return 0;
#endif
}

uint32_t logger_dropped(void)
{
	return dropped;
}

/* -------------------------------------------------------------------------- */
/* Lecture (download) — descripteur dédié, distinct de l'écriture               */
/* -------------------------------------------------------------------------- */

static struct fs_file_t log_read_file;
static bool read_open;

uint64_t logger_file_size(void)
{
	struct fs_dirent ent;

	if (!file_open) {
		return 0;
	}

	if (fs_stat(CONFIG_MYOX_LOG_FILENAME, &ent) != 0) {
		return 0;
	}

	return (uint64_t)ent.size;
}

ssize_t logger_read(uint8_t *buf, uint64_t offset, uint32_t len)
{
	int err;
	ssize_t rd;

	if (buf == NULL || len == 0) {
		return -EINVAL;
	}

	if (!read_open) {
		fs_file_t_init(&log_read_file);
		err = fs_open(&log_read_file, CONFIG_MYOX_LOG_FILENAME, FS_O_READ);
		if (err != 0) {
			return err;
		}
		read_open = true;
	}

	/* API fs_seek de Zephyr 4.x : off_t (et non l'ancien fs_off_t). */
	err = fs_seek(&log_read_file, (off_t)offset, FS_SEEK_SET);
	if (err != 0) {
		return err;
	}

	rd = fs_read(&log_read_file, buf, len);

	return rd;
}
