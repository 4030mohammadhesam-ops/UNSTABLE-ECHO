# ECHO Blueprint Library

The library contains two separate file formats. Check the extension before downloading or installing anything.

## Sponge schematic files (.schem)

These are Sponge v2 WorldEdit schematics for Java Edition. They are not Litematica .litematic files and are not vanilla datapack functions.

| Build | File | Dimensions | Market price |
|---|---|---:|---:|
| Unstable Nexus | unstable-nexus.schem | 17 × 10 × 17 | 120,000 ECHO POINTS |
| Unstable Faction Hall | faction-hall.schem | 15 × 8 × 15 | 85,000 ECHO POINTS |
| Nether Bastion | nether-bastion.schem | 15 × 8 × 15 | 62,000 ECHO POINTS |
| End Observatory | end-observatory.schem | 13 × 10 × 13 | 52,000 ECHO POINTS |
| Overworld Outpost | overworld-outpost.schem | 13 × 7 × 13 | 38,000 ECHO POINTS |

### Loading a .schem with WorldEdit

1. Download the .schem file after purchasing it from the ECHO Market.
2. Place it in the WorldEdit schematics folder for your server or client. The exact folder depends on the WorldEdit installation.
3. In Minecraft, use `//schem load <filename>` (without the .schem extension).
4. Check the preview position and available space, then use `//paste -a` to paste non-air blocks.
5. Keep a world backup and test the build in a spare area first.

The supplied files use Java 1.21-era block identifiers. A server or WorldEdit build with incompatible block mappings may report missing blocks; confirm compatibility before pasting into a main survival world.

## Expanded Unstable schematic collection

The ECHO Market catalog now includes 20 Sponge v2 schematic builds in total. The original five files remain available at their existing paths. Fifteen additional builds are stored in `unstable-expansion-pack.json` as Base64-encoded gzip/NBT payloads; the market decodes the selected payload into a normal `.schem` download after purchase.

| Build | Dimensions | Theme |
|---|---:|---|
| Echo Grand Citadel | 39 × 22 × 39 | Unstable flagship |
| Unstable Portal Sanctum | 31 × 18 × 31 | Portal complex |
| Echo Royal Library | 35 × 19 × 29 | Archive |
| Nether Transit Hub | 33 × 17 × 33 | Nether portal sanctuary |
| End Crystal Observatory | 35 × 24 × 35 | The End |
| Unstable Vault of Echoes | 29 × 16 × 29 | Treasury |
| Faction Capital Market | 41 × 18 × 33 | Economy district |
| Sky Island Airship Dock | 39 × 20 × 31 | Overworld sky port |
| Four Faction Council | 37 × 18 × 37 | Faction meeting hall |
| Overworld Emerald Garden | 35 × 15 × 35 | Overworld landmark |
| Nether Obsidian Citadel | 39 × 22 × 35 | Nether mega-build |
| End Voidwatch Tower | 29 × 28 × 29 | End watchtower |
| Echo Community Event Plaza | 37 × 18 × 37 | Community gathering space |
| Unstable Frontier Outpost | 31 × 15 × 31 | Frontier base |
| Echo Ancient Archive | 33 × 20 × 31 | Ancient knowledge |

All 15 expansion payloads are Sponge v2 NBT schematics marked with Minecraft Java 1.21.11 DataVersion 4671. The block palette uses identifiers available in the 1.21 series. Check the target server's WorldEdit block mappings before pasting. Keep a backup of the world before placing large builds.

## Updated community schematic names

Two event-focused builds use non-combat themes: **Nether Transit Hub** is a portal sanctuary, and **Echo Community Event Plaza** is a public gathering space. Their downloads are still Sponge v2 `.schem` files.

## Vanilla function files (.mcfunction)

These are small starter scripts, not schematic files:

- `overworld-outpost.mcfunction` — stone and oak starter base.
- `nether-bastion.mcfunction` — blackstone and basalt hub.
- `end-observatory.mcfunction` — compact purpur and end-stone tower.

### Using a .mcfunction

1. Add the selected function to a datapack namespace's `function` folder (Minecraft 1.21+; older versions use `functions`).
2. Reload the datapack.
3. Stand at the centre of a clear build area.
4. Run the function as an operator.

The function builds use relative coordinates around the execution position. Check block identifiers for your target Minecraft version before running them.
