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
