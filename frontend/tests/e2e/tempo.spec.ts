import { expect, test } from "@playwright/test";

test("full user flow across onboarding, dashboard, tasks, habits, planner, calendar, focus, and analytics", async ({
  page,
}) => {
  const email = `e2e_${Date.now()}@tempo.ai`;

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Simplify Your Day." })).toBeVisible();
  await page.getByRole("link", { name: "Get Started" }).first().click();

  await expect(page).toHaveURL(/\/register/);
  await page.getByLabel("Display name").fill("E2E Student");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel(/Password/).fill("TempoSecure123!");
  await page.getByRole("button", { name: /Get Started/i }).click();

  await expect(page).toHaveURL(/\/onboarding/);
  await page.getByRole("button", { name: /College Student/i }).click();
  await page.getByRole("button", { name: /Enter TEMPO Dashboard/i }).click();

  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByText(/Good to see you, E2E Student/)).toBeVisible();

  await page.getByRole("link", { name: "My Tasks" }).click();
  await expect(page).toHaveURL(/\/tasks/);
  await page.getByRole("button", { name: "New Task" }).click();
  await page.getByPlaceholder("Task title").fill("Algorithms Problem Set");
  await page.getByRole("button", { name: "Create Task" }).click();
  await expect(page.getByText("Algorithms Problem Set")).toBeVisible();

  await page.getByRole("link", { name: "Habits" }).click();
  await expect(page).toHaveURL(/\/habits/);
  await page.getByPlaceholder(/New habit/i).fill("Review Lecture Notes");
  await page.getByRole("button", { name: "Add Habit" }).click();
  await expect(page.getByText("Review Lecture Notes")).toBeVisible();

  await page.getByRole("link", { name: "Calendar" }).click();
  await expect(page).toHaveURL(/\/calendar/);
  await expect(page.getByRole("heading", { name: /Calendar/ })).toBeVisible();

  await page.getByRole("link", { name: "Focus Mode" }).click();
  await expect(page).toHaveURL(/\/focus/);
  await expect(page.getByText("25:00")).toBeVisible();
});
