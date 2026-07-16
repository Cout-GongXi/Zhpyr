# Zphyr application icon

## Behavior

The macOS bundle now uses an explicit Zphyr application icon: a white rounded document surface with subtle horizontal writing lines and a deep-gray brush-style Z mark. The DMG volume and the bundled `zphyr.app` both include the generated ICNS asset.

## Impact

The generated source artwork is stored at `src-tauri/icons/zphyr-icon-source.png` and is converted into the bundle icon at `src-tauri/icons/icon.icns`. Tauri's bundle configuration explicitly references the ICNS asset.

## Verification

Build the macOS DMG with `npm run tauri -- build --bundles dmg`, then inspect `.VolumeIcon.icns`, `zphyr.app/Contents/Resources/icon.icns`, and the application's `CFBundleIconFile` entry after mounting the DMG.

## Compatibility

This changes only macOS bundle artwork. Markdown documents, editor behavior, Rust Rope synchronization, and file saving are unaffected.
