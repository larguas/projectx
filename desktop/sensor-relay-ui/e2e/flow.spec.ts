import { expect, test } from "@playwright/test";

const BACKEND = "http://127.0.0.1:8100";

test.describe("parcours complet (P12)", () => {
  test("connexion → séance → arrêt → fin", async ({ page }) => {
    // 1. Connexion : flux device code, approbation côté faux backend.
    await page.goto("/ui");
    const loginBtn = page.getByRole("button", { name: "Se connecter" });
    await expect(loginBtn).toBeVisible({ timeout: 20_000 });
    await loginBtn.click();

    const codeEl = page.locator("code").first();
    await expect(codeEl).toBeVisible({ timeout: 15_000 });
    // Le code arrive après la réponse du POST (état de chargement entre les deux).
    await expect
      .poll(async () => (await codeEl.innerText()).trim(), { timeout: 15_000 })
      .not.toBe("");
    const userCode = (await codeEl.innerText()).trim();
    const approve = await page.request.post(`${BACKEND}/api/v1/auth/device/approve/`, {
      data: { user_code: userCode, approve: true },
    });
    expect(
      `${approve.status()} ${await approve.text()}`,
      `user_code=${JSON.stringify(userCode)}`,
    ).toMatch(/^2/);

    await expect(page.getByText("Connecté en tant que")).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "Accueil" }).click();
    await expect(page).toHaveURL(/\/ui\/home$/);

    // 2. Capteur : connexion synthétique via l'API locale (jeton /ui/config).
    const cfg = (await (await page.request.get("/ui/config")).json()) as { token: string };
    const sensor = await page.request.post("/v1/sensors/synthetic-001/connect", {
      headers: { authorization: `Bearer ${cfg.token}` },
    });
    expect(sensor.status()).toBe(200);

    // 3. Nouvelle séance : athlète + setup, préflight OK, démarrage.
    await page.goto("/ui/new-session");
    // « main » : exclut la combobox de langue du header (premier <select> du DOM).
    const selects = page.locator("main select");
    await expect(selects.first()).toHaveCount(1);
    await expect(async () => {
      expect(await selects.nth(0).locator("option").count()).toBeGreaterThan(1);
      expect(await selects.nth(1).locator("option").count()).toBeGreaterThan(1);
    }).toPass({ timeout: 20_000 });
    await selects.nth(0).selectOption({ index: 1 });
    await selects.nth(1).selectOption({ index: 1 });

    await page.getByRole("button", { name: "Vérifications préalables" }).click();
    const startBtn = page.getByRole("button", { name: "Démarrer la séance" });
    await expect(startBtn).toBeEnabled({ timeout: 45_000 }); // sonde qualité ~3 s
    await startBtn.click();

    // 4. Enregistrement : live + arrêt une fois des blocs persistés.
    await expect(page).toHaveURL(/\/ui\/recording$/);
    const stopBtn = page.getByRole("button", { name: "Arrêter l'acquisition" });
    await expect(stopBtn).toBeVisible({ timeout: 30_000 });

    await expect
      .poll(
        async () =>
          ((
            await (
              await page.request.get("/v1/outbox", {
                headers: { authorization: `Bearer ${cfg.token}` },
              })
            ).json()
          ) as { pending_blocks: number }).pending_blocks,
        { timeout: 45_000 },
      )
      .toBeGreaterThan(0);
    await stopBtn.click();

    // 5. Fin : l'arrêt attend le vidage complet (upload) ; l'UI bascule sur /end.
    await expect(page).toHaveURL(/\/ui\/end$/, { timeout: 120_000 });
    await expect(page.getByText("Fin de séance")).toBeVisible();
    await expect(page.getByText("Réessayer")).toHaveCount(0); // pas d'erreur affichée
  });
});
