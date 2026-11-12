"""Buffer : regroupe les échantillons en segments de blocs."""

from __future__ import annotations

from dataclasses import dataclass, field

from emg_agent.adapters.types import ChannelSpec, SampleFrame, SensorInfo
from emg_agent.buffer.formatter import Segment
from emg_agent.collector.events import QualityReport
from emg_agent.protocol.clock import AcquisitionClock
from emg_agent.protocol.models import ConnectionType, DataType


@dataclass(slots=True)
class _StreamState:
    device_id: str
    data_type: DataType
    sample_rate: float
    sensor_channel_ids: list[str]
    block_duration_ms: int
    max_block_samples: int | None
    clock: AcquisitionClock
    # accumulated per sensor channel
    samples: dict[str, list[float]] = field(default_factory=dict)
    # sample index of first sample in current buffer (relative to clock start)
    start_index: int | None = None
    dropped_in_block: int = 0
    last_counter_end: int | None = None

    def __post_init__(self) -> None:
        if not self.samples:
            self.samples = {cid: [] for cid in self.sensor_channel_ids}

    @property
    def count(self) -> int:
        if not self.samples:
            return 0
        return len(next(iter(self.samples.values())))

    def target_samples(self) -> int:
        n = max(1, round(self.sample_rate * self.block_duration_ms / 1000.0))
        if self.max_block_samples is not None:
            n = min(n, self.max_block_samples)
        return n

    def is_full(self) -> bool:
        return self.count >= self.target_samples()

    def clear(self) -> None:
        for cid in self.samples:
            self.samples[cid] = []
        self.start_index = None
        self.dropped_in_block = 0


class SignalBuffer:
    """Regroupe par (device, data_type) et produit des segments."""

    def __init__(
        self,
        *,
        session_id: str,
        device_id: str,
        sensor_info: SensorInfo,
        connection_type: ConnectionType | None = None,
        block_duration_ms: int = 200,
        max_block_samples: int | None = None,
        quality: QualityReport | None = None,
    ) -> None:
        if block_duration_ms < 100 or block_duration_ms > 500:
            # clamp softly to spec range
            block_duration_ms = max(100, min(500, block_duration_ms))
        self.session_id = session_id
        self.device_id = device_id
        self.sensor_info = sensor_info
        self.connection_type = connection_type
        self.block_duration_ms = block_duration_ms
        self.max_block_samples = max_block_samples
        self.quality = quality
        self._streams: dict[DataType, _StreamState] = {}
        self._clocks: dict[float, AcquisitionClock] = {}
        self._global_index: dict[DataType, int] = {}
        self._init_streams()

    @property
    def primary_clock(self) -> AcquisitionClock | None:
        """Horloge d'acquisition de l'appareil principal (premier flux)."""
        if not self._clocks:
            return None
        return next(iter(self._clocks.values()))

    def _clock_for_rate(self, rate: float) -> AcquisitionClock:
        clk = self._clocks.get(rate)
        if clk is None:
            clk = AcquisitionClock(rate)
            self._clocks[rate] = clk
        return clk

    def _init_streams(self) -> None:
        by_type: dict[DataType, list[ChannelSpec]] = {}
        for ch in self.sensor_info.channels:
            by_type.setdefault(ch.data_type, []).append(ch)
        for dtype, specs in by_type.items():
            rate = float(specs[0].sample_rate)
            st = _StreamState(
                device_id=self.device_id,
                data_type=dtype,
                sample_rate=rate,
                sensor_channel_ids=[s.id for s in specs],
                block_duration_ms=self.block_duration_ms,
                max_block_samples=self.max_block_samples,
                clock=self._clock_for_rate(rate),
            )
            self._streams[dtype] = st
            self._global_index[dtype] = 0

    def _emit_segment(self, st: _StreamState) -> Segment | None:
        n = st.count
        if n <= 0 or st.start_index is None:
            st.clear()
            return None
        acq_ts = st.clock.timestamp_for_sample(st.start_index)
        seg = Segment(
            session_id=self.session_id,
            device_id=self.device_id,
            data_type=st.data_type,
            sample_rate=st.sample_rate,
            acquisition_timestamp=acq_ts,
            channels={cid: list(vals) for cid, vals in st.samples.items()},
            sample_timestamps=None,
            dropped_samples=st.dropped_in_block,
            connection_type=self.connection_type,
            device_model=self.sensor_info.model_code,
        )
        st.clear()
        return seg

    def _close_all(self) -> list[Segment]:
        out: list[Segment] = []
        for st in self._streams.values():
            seg = self._emit_segment(st)
            if seg is not None:
                out.append(seg)
        return out

    def _channels_for_type(
        self, frame: SampleFrame, dtype: DataType
    ) -> dict[str, tuple[float, ...]]:
        ids = set(self._streams[dtype].sensor_channel_ids)
        return {cid: vals for cid, vals in frame.values.items() if cid in ids}

    def push(
        self,
        frame: SampleFrame,
        dropped_before: int = 0,
        gap: bool = False,
        stream_end: bool = False,
    ) -> list[Segment]:
        """Ajoute une trame et retourne les segments prêts."""
        segments: list[Segment] = []

        # Sur trou/déconnexion (gap) : fermer les blocs ouverts avant d'ajouter.
        if gap or stream_end:
            segments.extend(self._close_all())

        # Si des échantillons ont été perdus avant cette trame, on avance l'index
        # global pour refléter le trou (timestamps continus sauf trous déclarés).
        if dropped_before > 0:
            # répartir le drop sur les flux proportionnellement à leur sample_rate?
            # device_counter est commun; on applique au flux principal (tous types
            # partagent la même cadence de trame dans nos adaptateurs, ou on approx).
            for dtype, _st in self._streams.items():
                # estimer drop en échantillons de ce flux
                # si frame cadence commune, dropped_before est en échantillons du flux source
                st_drop = dropped_before
                self._global_index[dtype] = self._global_index.get(dtype, 0) + st_drop

        for dtype, st in self._streams.items():
            sub = self._channels_for_type(frame, dtype)
            if not sub:
                continue
            # nombre d'échantillons dans cette trame pour ce flux
            n = len(next(iter(sub.values())))
            if n <= 0:
                continue

            # Déterminer l'index de départ du segment si nouveau bloc
            if st.start_index is None:
                # utiliser compteur device si disponible, sinon index global
                if frame.device_counter is not None:
                    st.start_index = frame.device_counter
                    # si on avait un drop avant, device_counter reflète déjà le saut
                else:
                    st.start_index = self._global_index.get(dtype, 0)
            if dropped_before > 0:
                st.dropped_in_block += dropped_before

            # Ajouter les échantillons canal par canal
            for cid in st.sensor_channel_ids:
                vals = sub.get(cid)
                if vals is None:
                    # canal manquant dans la trame : remplir de zéros pour garder l'alignement
                    st.samples[cid].extend([0.0] * n)
                else:
                    st.samples[cid].extend(float(x) for x in vals)

            # Mettre à jour index global (si pas de device counter, on suit nous-mêmes)
            if frame.device_counter is not None:
                self._global_index[dtype] = frame.device_counter + n
            else:
                self._global_index[dtype] = st.start_index + st.count
            st.last_counter_end = self._global_index[dtype]

            # Émettre tant que le bloc atteint la durée/taille cible
            while st.is_full():
                target = st.target_samples()
                if st.count == target:
                    seg = self._emit_segment(st)
                    if seg is not None:
                        segments.append(seg)
                else:
                    # découper : garder le surplus pour le bloc suivant
                    seg_channels = {cid: vals[:target] for cid, vals in st.samples.items()}
                    remainder = {cid: vals[target:] for cid, vals in st.samples.items()}
                    assert st.start_index is not None
                    acq_ts = st.clock.timestamp_for_sample(st.start_index)
                    segments.append(
                        Segment(
                            session_id=self.session_id,
                            device_id=self.device_id,
                            data_type=st.data_type,
                            sample_rate=st.sample_rate,
                            acquisition_timestamp=acq_ts,
                            channels=seg_channels,
                            sample_timestamps=None,
                            dropped_samples=st.dropped_in_block,
                            connection_type=self.connection_type,
                            device_model=self.sensor_info.model_code,
                        )
                    )
                    st.samples = remainder
                    st.start_index = st.start_index + target
                    st.dropped_in_block = 0

        return segments

    def flush(self) -> list[Segment]:
        """Vidage final à l'arrêt."""
        return self._close_all()
