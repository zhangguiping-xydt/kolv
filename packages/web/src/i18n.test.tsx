import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  EN,
  I18nProvider,
  ZH,
  localizeCategory,
  localizeMatchMode,
  localizeSeverity,
  localizeSourceHint,
  useI18n,
  type I18nKey,
} from "./i18n";

function Probe() {
  const { locale, setLocale, toggleLocale, t } = useI18n();
  return (
    <>
      <output data-testid="locale">{locale}</output>
      <output data-testid="hits">{t("memRecallsUnit", { n: 3 })}</output>
      <output data-testid="inbox">{t("navInbox")}</output>
      <button onClick={toggleLocale}>toggle</button>
      <button onClick={() => setLocale("zh")}>to Chinese</button>
    </>
  );
}

function renderProbe() {
  return render(
    <I18nProvider>
      <Probe />
    </I18nProvider>,
  );
}

const text = (testId: string) => screen.getByTestId(testId).textContent;

const placeholders = (value: string) => Array.from(value.matchAll(/\{(\w+)\}/g), (m) => m[1]).sort();

describe("translation tables", () => {
  const keys = Object.keys(EN) as I18nKey[];

  it("translates every English key into a non-empty Chinese string", () => {
    expect(keys.length).toBeGreaterThan(200);
    expect(Object.keys(ZH).sort()).toEqual(keys.slice().sort());
    for (const key of keys) expect(ZH[key].trim(), key).not.toBe("");
  });

  it("uses the same interpolation placeholders in both languages", () => {
    for (const key of keys) expect(placeholders(ZH[key]), key).toEqual(placeholders(EN[key]));
  });
});

describe("I18nProvider", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.lang = "";
  });

  afterEach(() => {
    cleanup();
    Reflect.deleteProperty(navigator, "language");
  });

  it("starts in English and interpolates variables", () => {
    renderProbe();
    expect(text("locale")).toBe("en");
    expect(text("hits")).toBe("3 hits");
    expect(text("inbox")).toBe("Review Inbox");
    expect(document.documentElement.lang).toBe("en");
    expect(document.title).toBe("Kolv — Local-First AI Knowledge Compiler");
  });

  it("restores a saved locale", () => {
    window.localStorage.setItem("kolv_locale", "zh");
    renderProbe();
    expect(text("locale")).toBe("zh");
    expect(text("hits")).toBe("命中 3 次");
    expect(text("inbox")).toBe("Diff 审核箱");
    expect(document.documentElement.lang).toBe("zh-CN");
  });

  it("follows a Chinese browser language when nothing is saved", () => {
    Object.defineProperty(navigator, "language", { configurable: true, get: () => "zh-CN" });
    renderProbe();
    expect(text("locale")).toBe("zh");
  });

  it("toggles the locale and remembers the choice", () => {
    renderProbe();
    fireEvent.click(screen.getByRole("button", { name: "toggle" }));
    expect(text("locale")).toBe("zh");
    expect(window.localStorage.getItem("kolv_locale")).toBe("zh");
    fireEvent.click(screen.getByRole("button", { name: "toggle" }));
    expect(text("locale")).toBe("en");
    expect(window.localStorage.getItem("kolv_locale")).toBe("en");
  });

  it("switches to an explicit locale without toggling back", () => {
    window.localStorage.setItem("kolv_locale", "zh");
    renderProbe();
    fireEvent.click(screen.getByRole("button", { name: "to Chinese" }));
    expect(text("locale")).toBe("zh");
  });

  it("rejects useI18n outside a provider", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<Probe />)).toThrow("useI18n must be used within I18nProvider");
  });
});

describe("localize helpers", () => {
  it("localizes categories only for Chinese and keeps unknown ones", () => {
    expect(localizeCategory("Architecture", "zh")).toBe("架构总览");
    expect(localizeCategory("Architecture", "en")).toBe("Architecture");
    expect(localizeCategory("Custom", "zh")).toBe("Custom");
  });

  it("localizes match modes case-insensitively", () => {
    expect(localizeMatchMode("Hybrid", "zh")).toBe("混合检索");
    expect(localizeMatchMode("hybrid", "en")).toBe("hybrid");
    expect(localizeMatchMode("unknown", "zh")).toBe("unknown");
  });

  it("maps severity to two Chinese labels and uppercases English", () => {
    expect(localizeSeverity("high", "zh")).toBe("高危冲突");
    expect(localizeSeverity("medium", "zh")).toBe("中度冲突");
    expect(localizeSeverity("high", "en")).toBe("HIGH");
  });

  it("localizes known source hints", () => {
    expect(localizeSourceHint("Obsidian Vault", "zh")).toBe("Obsidian 知识库");
    expect(localizeSourceHint("Obsidian Vault", "en")).toBe("Obsidian Vault");
    expect(localizeSourceHint("Elsewhere", "zh")).toBe("Elsewhere");
  });
});
