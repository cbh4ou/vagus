# Vagus Binary Columnar ABI Wire Spec (`VGBN v1`)

Zero-copy, little-endian, 8-byte-aligned columnar market-data container for **Blood `vagus_abi`**, **WebAssembly (`wasm32-unknown`)**, **C11 (`libvagus.so`)**, **Python (`numpy.frombuffer`)**, and **JavaScript (`BigInt64Array` / `Float64Array`)**.

Eliminates multi-megabyte JSON parsing overhead when feeding multi-year multi-asset bar histories into `vagus_run_bin`.

---

## 1. Byte Layout (`VGBN v1`)

All integers and IEEE-754 floats are **little-endian**. Every section follows the previous section immediately with explicit zero-byte padding before the numeric block.

### 1.1 Fixed Header (`28 bytes`, offset `0..28`)

| Offset | Field | Type | Value / Invariant |
| --- | --- | --- | --- |
| `0..4` | `magic` | `[u8; 4]` | ASCII `"VGBN"` (`0x56, 0x47, 0x42, 0x4E`) |
| `4..8` | `version` | `u32` LE | `1` |
| `8..12` | `flags` | `u32` LE | `0` (reserved bitfield; readers reject unknown non-zero bits) |
| `12..16` | `n_syms` | `u32` LE | Number of instrument series (`>= 1`) |
| `16..20` | `n_bars` | `u32` LE | Number of aligned timeline bars (`>= 1`) |
| `20..24` | `n_ext` | `u32` LE | Number of optional external feature series (`>= 0`) |
| `24..28` | `reserved` | `u32` LE | `0` |

### 1.2 Variable-Length Metadata Tables (starting at offset `28`)

1. **Symbol table (`n_syms` entries):**
   - For `s` in `0..n_syms`:
     - `len: u16` LE (UTF-8 byte length; `1..=64` recommended)
     - `name: [u8; len]` (UTF-8 symbol, e.g. `"BTC-USD"`, `"SPY"`)
2. **External series name table (`n_ext` entries):**
   - For `k` in `0..n_ext`:
     - `name_len: u16` LE
     - `name: [u8; name_len]` (UTF-8 feature name, e.g. `"DXY"`, `"VIX"`, `"FED_RATE"`)

### 1.3 Alignment Padding

Zero-pad with `pad = (8 - (offset % 8)) % 8` bytes (`0x00`) immediately after the name tables so **`data_offset % 8 == 0`**.

Because every numeric array below has element width `8` bytes (`i64` / `f64`), **all arrays are guaranteed 8-byte aligned** when the container buffer itself is 8-byte aligned (guaranteed by `blood_alloc(size, 16)` in Wasm and standard `malloc`/`numpy` allocations).

### 1.4 Aligned Columnar Numeric Arrays (starting at `data_offset`)

Let `N = n_syms * n_bars`. All 2D arrays are **row-major**: element `[sym_idx, bar_idx]` lives at index `sym_idx * n_bars + bar_idx`.

| Order | Array | Type | Count | Bytes | Notes |
| --- | --- | --- | --- | --- | --- |
| 1 | `timestamps` | `i64` LE | `n_bars` | `8 * n_bars` | Strictly ascending UTC epoch `close_ts_ns` |
| 2 | `opens` | `f64` LE | `N` | `8 * N` | `0.0` for pre-listing / unlisted bars |
| 3 | `highs` | `f64` LE | `N` | `8 * N` | `0.0` for pre-listing / unlisted bars |
| 4 | `lows` | `f64` LE | `N` | `8 * N` | `0.0` for pre-listing / unlisted bars |
| 5 | `closes` | `f64` LE | `N` | `8 * N` | `0.0` for pre-listing / unlisted bars (causal forward-fill after listing) |
| 6 | `volumes` | `f64` LE | `N` | `8 * N` | `0.0` when unlisted or forward-filled |
| 7 | `fundings` | `f64` LE | `N` | `8 * N` | Perp funding rate in bps (`0.0` for spot/TradFi) |
| 8 | `ext_values` | `f64` LE | `n_ext * n_bars` | `8 * n_ext * n_bars` | Optional external series aligned to `timestamps`; **`NaN` for missing/pre-start** |

**Exact expected total byte size:**
```text
total_bytes = data_offset
            + 8 * n_bars
            + 6 * 8 * (n_syms * n_bars)
            + 8 * (n_ext * n_bars)
```

Encoders and decoders MUST validate:
1. `len >= 28`, `magic == "VGBN"`, `version == 1`, `flags == 0`.
2. Overflow-safe byte-count math (`checked_mul` / `checked_add`).
3. `total_bytes == buf.len()` (reject truncated or trailing garbage).
4. Valid UTF-8 symbol & external series names, and strictly ascending `timestamps`.

---

## 2. C11 / WebAssembly Export Signatures (`vagus_abi`)

All exports follow Vagus's existing **zero-global, caller-owned two-call buffer convention** (`needed = vagus_*(..., out_ptr, out_len)`):
- If `needed <= out_len`, the exact result bytes are written to `out_ptr[0..needed]`.
- If `needed > out_len` (including `out_len == 0`), nothing beyond `out_len` is written; the caller reallocates a buffer of at least `needed` bytes and retries.
- In Wasm32, allocate caller buffers with `blood_alloc(size, 16) >>> 0` (16-byte aligned!) and release with `blood_free(ptr, size)`.

```c
// Run backtest + optional MCPT directly from a JSON request (strategy, account,
// mcpt, optional overrides — WITHOUT dataset JSON) + a VGBN v1 binary buffer.
// Returns needed UTF-8 JSON bytes for the BacktestResult/McptResult response.
extern uint64_t vagus_run_bin(
    const uint8_t *req_ptr, size_t req_len,
    const uint8_t *bin_ptr, size_t bin_len,
    uint8_t *out_ptr,       size_t out_len
);

// Parse arbitrary CSV bytes (header + date/timestamp + OHLCV columns) into a
// canonical BarSeries JSON payload using pure-Blood `pkg/csv`.
// Returns needed UTF-8 JSON bytes.
extern uint64_t vagus_parse_csv_json(
    const uint8_t *in_ptr,  size_t in_len,
    uint8_t *out_ptr,       size_t out_len
);

// Parse CSV bytes directly into a VGBN v1 binary columnar buffer (zero-copy
// ready for immediate `vagus_run_bin` calls).
// Returns needed VGBN byte length (0 on trap; check blood_last_trap_code()).
extern uint64_t vagus_csv_to_bin(
    const uint8_t *in_ptr,  size_t in_len,
    uint8_t *out_ptr,       size_t out_len
);
```

### Zero-Copy Host View Examples

- **JavaScript (Wasm linear memory):**
  ```js
  const ts = new BigInt64Array(memory.buffer, binPtr + dataOffset, nBars);
  const closes = new Float64Array(memory.buffer, binPtr + closesOffset, nSyms * nBars);
  ```
- **Python (`numpy`):**
  ```python
  ts = np.frombuffer(buf, dtype="<i8", count=n_bars, offset=data_offset)
  closes = np.frombuffer(buf, dtype="<f8", count=n_syms * n_bars, offset=closes_offset).reshape(n_syms, n_bars)
  ```
