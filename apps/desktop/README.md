# Kolv Desktop (Tauri v2)

Lightweight native desktop shell (~15MB) wrapping the Kolv Web UI and local Node compiler runtime for macOS, Windows, and Linux.

## Prerequisites
- [Rust toolchain](https://rustup.rs/) (`rustup`)
- Node.js >= 22.13 & pnpm 9

## Build Locally

```bash
# From repository root:
pnpm build
cd apps/desktop
pnpm install
pnpm tauri dev    # Launch live desktop app
pnpm tauri build  # Build native .dmg / .msi / .AppImage
```
