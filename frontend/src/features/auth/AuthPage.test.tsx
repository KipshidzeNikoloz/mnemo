import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AuthPage } from "./AuthPage";

const { loginMutate, registerMutate } = vi.hoisted(() => ({
  loginMutate: vi.fn(),
  registerMutate: vi.fn(),
}));

vi.mock("../../api/queries", () => ({
  useLogin: () => ({ mutate: loginMutate, isPending: false }),
  useRegister: () => ({ mutate: registerMutate, isPending: false }),
}));

describe("AuthPage", () => {
  beforeEach(() => {
    loginMutate.mockReset();
    registerMutate.mockReset();
  });

  it("exposes tab semantics and swaps panels between sign in and register", async () => {
    const user = userEvent.setup();
    render(<AuthPage />);

    const loginTab = screen.getByRole("tab", { name: "Sign in" });
    const registerTab = screen.getByRole("tab", { name: "Register" });

    expect(loginTab).toHaveAttribute("aria-selected", "true");
    expect(registerTab).toHaveAttribute("aria-selected", "false");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Welcome back");
    expect(screen.getByRole("tabpanel")).toHaveAttribute("aria-labelledby", "auth-tab-login");

    await user.click(registerTab);

    expect(registerTab).toHaveAttribute("aria-selected", "true");
    expect(loginTab).toHaveAttribute("aria-selected", "false");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Create your journal");
    expect(screen.getByRole("tabpanel")).toHaveAttribute("aria-labelledby", "auth-tab-register");
    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(screen.getByLabelText("Username")).toBeInTheDocument();
  });

  it("toggles password visibility and resets it when switching tabs", async () => {
    const user = userEvent.setup();
    render(<AuthPage />);

    const password = screen.getByLabelText("Password");
    expect(password).toHaveAttribute("type", "password");

    await user.type(password, "hunter2");
    await user.click(screen.getByRole("button", { name: "Show password" }));

    expect(password).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: "Hide password" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await user.click(screen.getByRole("tab", { name: "Register" }));

    const registerPassword = screen.getByLabelText("Password");
    expect(registerPassword).toHaveAttribute("type", "password");
    expect(registerPassword).toHaveValue("hunter2");
    expect(screen.getByRole("button", { name: "Show password" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(screen.queryByRole("button", { name: "Hide password" })).not.toBeInTheDocument();
  });
});
