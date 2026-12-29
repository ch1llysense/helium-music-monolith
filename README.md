# Helium · Music Studio (Modular Monolith)

Aplikacja muzyczna typu **„invisible DAW”** z pełnoekranowym wizualizerem 3D (neonowy tunel + cyjanowa autostrada MIDI), sterowana **głosem, nuceniem i tekstem (PL/EN)** oraz wyposażona w podgląd telemetryczny **`JSON_STREAM`** — zainspirowana grudniowym demo **Google Gemini Helium (disco music demo)** z 2026 roku i zbudowana jako czysty **Modular Monolith** bez zewnętrznych zależności runtime.

## Architektura: Modular Monolith

Jeden proces (`src/main.mjs`), **9 ściśle odizolowanych modułów** komunikujących się wyłącznie przez swoje publiczne fasady (`index.mjs`) oraz wewnątrzprocesowy `EventBus` + transakcyjny `CommandBus`:

```text
src/
├── main.mjs                     # Composition Root
├── core/                        # Shared kernel: EventBus, CommandBus (atomic undo/redo), Errors
└── modules/
    ├── music-theory/            # Skale, akordy, generatory groove'u, kwantyzacja nucenia (Hz -> MIDI)
    ├── session/                 # Agregat sesji DAW, historia undo/redo, zapis JSON, eksport .mid
    ├── presets/                 # Gotowe sesje (Helium Disco 1979, Synthwave, House, Funk, Puste)
    ├── studio-tools/            # 18 zunifikowanych narzędzi (UI = głos = AI = MCP)
    ├── voice-hum/               # Logowanie wypowiedzi, filtr reakcji i potok hum-to-MIDI
    ├── ai-composer/             # Offline interpreter PL/EN + opcjonalny adapter Gemini API
    ├── streaming/               # Hub SSE rozsyłający JSON_STREAM i zmiany sesji w czasie rzeczywistym
    └── api/                     # HTTP REST + SSE + endpoint JSON-RPC MCP (/mcp) + pliki statyczne
```

Reguły granic modułów (zakaz importowania plików `internal/*` z innego modułu i zakaz cykli) są automatycznie weryfikowane przez test [architecture.test.mjs](file:///home/antigravity/helium-music-monolith/tests/architecture.test.mjs).

## Główne funkcje

- **Silnik syntezy Web Audio (`public/js/audio-engine.js`)**: perkusja 909/707/808, **phaser organ**, disco piano, warm pad, e-piano, octave disco bass, acid 303 bass, iskrzące arpeggio FM, lead synth, smyczki disco, pogłos konwolucyjny, ping-pong delay i **sidechain ducking** (`Clean Mix`).
- **Wizualizer 3D Neon Tunnel (`public/js/visualizer.js`)**: pulsujące koncentryczne pierścienie, **cyjanowa autostrada nut MIDI** z aktywnej sesji, pływające płyty, złote dyski, spektrum radialne i zmiana palety pod sekcje utworu (`INTRO`, `BUILD`, `BREAKDOWN`, `DROP`, `OUTRO`).
- **Głos & Nucenie (`public/js/ears.js`)**:
  - `Space` — rozpoznawanie mowy PL/EN (Web Speech API) + fallback tekstowy.
  - `H` — wykrywanie wysokości dźwięku z mikrofonu (autokorelacja) i kwantyzacja do skali na ścieżkę `topLine` (plus przycisk **„Zanuć demo → topLine”** do testu bez mikrofonu).
  - `V` (w zakładce **Wokal & Eksport**) — nagrywanie 4-sekundowej pętli wokalnej z trybami `dry`, `tune`, `harmony`, `vocoder`.
- **`JSON_STREAM` (`J`)**: żywy strumień zdarzeń z `EventBus`, w tym filtrowanie reakcji (np. *„Sztos!”*, *„Nice.”*) bez uruchamiania narzędzi.
- **Tryb projekcji (`F`)**: ukrywa panele UI, zostawiając pełnoekranowy wizualizer.
- **Eksport & MCP**: eksport Standard MIDI File (`.mid`), render offline **WAV (`.wav`)**, zapis/wczytywanie sesji JSON oraz serwer **MCP** pod `POST /mcp` (`initialize`, `tools/list`, `tools/call`).

## Uruchomienie

Wymagany Node.js 20+ (brak `npm install` — 0 zewnętrznych zależności):

```bash
npm start
# http://localhost:4321
```

Na Windowsie możesz też po prostu kliknąć dwukrotnie [start-helium.bat](file:///home/antigravity/helium-music-monolith/start-helium.bat) — sprawdzi Node.js, uruchomi serwer i automatycznie otworzy przeglądarkę.

Opcjonalne podłączenie żywego modelu Gemini API:

```bash
GEMINI_API_KEY="twój-klucz" GEMINI_MODEL="gemini-2.5-flash" npm start
```

## Testy (w tym test granic Modular Monolith)

```bash
npm test
```

## Skróty klawiszowe

- `Shift + Space` — Play / Stop
- `Space` — Mów komendę (mikrofon)
- `H` — Zanuć melodię (hum-to-MIDI)
- `J` — Pokaż / ukryj `JSON_STREAM`
- `L` — Otwórz / zamknij panel Studio (Mikser, Loop/Nuty, Wokal, Architektura)
- `F` — Tryb projekcji
- `Esc` — Zamknij panele / wyjdź z projekcji
