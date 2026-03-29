# Italian Address Normalizer

A batch CLI tool that normalizes Italian addresses from an Excel file using a three-pass strategy: Google Maps Geocoding API (with retry), then Claude AI as a fallback. Results are written to structured Excel output files.

---

## Overview

The tool reads a list of raw addresses from an `.xlsx` input file, deduplicates them, and attempts to resolve each one into a structured schema with street, house number, postal code, municipality, and country. Addresses that cannot be resolved end up in a separate error file.

**Three-pass normalization strategy:**

1. **Pass 1 — Google Geocoding API** — sends all unique addresses in batches of 50. Supports exponential backoff for rate-limit errors.
2. **Pass 2 — Google Retry** — re-attempts all Pass 1 failures through Google once more.
3. **Pass 3 — Claude AI Fallback** — sends remaining failures to Claude (Haiku model) in batches of 10 for intelligent parsing of malformed or abbreviated addresses.

---

## Data Flow

```
┌─────────────────────────────┐
│  Input XLSX file            │  (path from FILE_PATH_XLSX env var)
└────────────┬────────────────┘
             │
             ▼
     Deduplication (Map)
             │
             ▼
┌────────────────────────────────────┐
│  Pass 1: Google Geocoding API      │  batch size: 50
│  (with up to 3 retries + backoff)  │
└────────────┬───────────────────────┘
             │ failures
             ▼
┌────────────────────────────────────┐
│  Pass 2: Google Geocoding Retry    │  batch size: 50
└────────────┬───────────────────────┘
             │ failures
             ▼
┌────────────────────────────────────┐
│  Pass 3: Claude AI Fallback        │  batch size: 10
│  (Anthropic Haiku model)           │
└────────────┬───────────────────────┘
             │
             ▼
     Result assembly
     + duplicate expansion
             │
      ┌──────┴──────┐
      ▼             ▼
output.xlsx   outputErrors.xlsx
(successes)    (unresolved)
```

---

## Project Structure

```
italian-address-normalizer/
├── src/
│   ├── app.js                  # Entry point: loads .env, starts pipeline
│   ├── addressValidator.js     # Core orchestrator: 3-pass pipeline, helpers
│   ├── httpClient.js           # Google Maps Geocoding API client
│   ├── aiClient.js             # Anthropic Claude AI client
│   ├── xlsxReader.js           # Reads XLSX input files
│   └── xlsxWriter.js           # Writes XLSX output files
├── tests/
│   └── addressValidator.test.js
├── data/                       # Input files (gitignored)
├── output/                     # Output files (gitignored)
├── .env.example                # Environment variable template
└── package.json
```

---

## Prerequisites

- **Node.js** v18 or higher
- **npm** v8 or higher
- A **Google Maps Geocoding API** key
- An **Anthropic API** key (for Claude fallback)

---

## Installation

```bash
# 1. Clone the repository
git clone <repository-url>
cd italian-address-normalizer

# 2. Install dependencies
npm install

# 3. Create and populate the environment file
cp .env.example .env
# Open .env and fill in the required values (see Configuration below)
```

---

## Configuration

All settings are managed via environment variables. Copy `.env.example` to `.env` and fill in the values.

| Variable | Required | Description |
|---|---|---|
| `FILE_PATH_XLSX` | **Yes** | Path to the input XLSX file (e.g. `./data/addresses.xlsx`) |
| `GOOGLE_API_KEY` | **Yes** | Google Maps Geocoding API key |
| `ANTHROPIC_API_KEY` | **Yes** | Anthropic API key for Claude |
| `PROXY_URL` | No | HTTP/HTTPS proxy URL for outbound requests (e.g. `http://proxy.example.com:80`) |
| `ANTHROPIC_BASE_URL` | No | Custom base URL for the Anthropic API (e.g. a LiteLLM proxy) |

> **Note:** The `.env` file is gitignored. Never commit real credentials.

---

## Usage

### Run the normalization pipeline

```bash
npm start
```

This reads addresses from the file specified in `FILE_PATH_XLSX`, processes them, and writes results to:
- `output/output.xlsx` — successfully normalized addresses
- `output/outputErrors.xlsx` — addresses that could not be resolved

### Run tests

```bash
npm test
```

---

## Output Format

### `output/output.xlsx` — Normalized addresses

Each row maps to the following 9-column schema:

| Column | Header | Description |
|---|---|---|
| 0 | `ADDRESS_TYPE` | Address type code (reserved) |
| 1 | `MUNICIPALITY` | Municipality name |
| 2 | `STREET_TYPE` | Street type code (reserved) |
| 3 | `COUNTRY` | Country name |
| 4 | `DISTRICT` | Locality / district |
| 5 | `LOCALITY` | Locality (same as `DISTRICT`) |
| 6 | `STREET` | Street name + house number |
| 7 | `HOUSE_NUMBER` | House number |
| 8 | `POSTAL_CODE` | Postal code |

### `output/outputErrors.xlsx` — Unresolved addresses

| Column | Header | Description |
|---|---|---|
| 0 | `ADDRESS` | Original raw address string |
| 1 | `ERROR` | Reason for failure (e.g. `ZERO_RESULTS`, `Missing required fields`, `AI: address not parseable`) |

---

## How It Works

### Validation

An address is considered **successfully normalized** only when all three of these fields are present: `street`, `municipality`, and `postalCode`. If any is missing, the address is treated as a failure and passed to the next pass.

### Retry & backoff (Google)

Each Google API call supports up to **3 retries** with exponential backoff (1s → 2s → 4s) on `OVER_QUERY_LIMIT` errors and network failures.

### Claude AI prompt

When an address reaches Pass 3, Claude is asked to act as an Italian address expert and return a structured JSON object:

```json
{
  "parsed": true,
  "street": "...",
  "houseNumber": "...",
  "postalCode": "...",
  "municipality": "...",
  "province": "...",
  "region": "...",
  "country": "..."
}
```

If the address cannot be interpreted, Claude returns `{ "parsed": false }`.

### Deduplication

Input rows are deduplicated before processing to avoid redundant API calls. After processing, results are expanded back to match the original row count, so the output file has the same number of rows as the input.

---

## Testing

Tests are written with **Jest** and cover the core business logic in `addressValidator.js`. All external dependencies (`httpClient`, `aiClient`) are fully mocked — no real API calls are made during testing.

```bash
npm test
```

**Test suites:**

| Suite | Tests | Coverage |
|---|---|---|
| `buildAddressArray` | 7 | Maps components to 9-element output schema |
| `extractAddressComponents` | 3 | Parses Google API response components |
| `isValidAddress` | 5 | Validates required fields |
| `processGoogleAddress` | 5 | Google pass: success, ZERO_RESULTS, retry, errors |
| `processAIAddress` | 4 | AI pass: success, missing fields, unparseable, error |
| `processInBatches` | 3 | Batch size, concurrency, empty input |

---

## License

ISC © Rosario Simeti
