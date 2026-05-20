import { test as setup } from "@playwright/test";
import { loginAs, storageStatePath, type RoleKey } from "./helpers/auth";

const ROLES: RoleKey[] = ["customer", "seller", "admin", "b2b", "agent"];

for (const role of ROLES) {
  setup(`authenticate ${role}`, async ({ page }) => {
    await loginAs(page, role);
    await page.context().storageState({ path: storageStatePath(role) });
  });
}
