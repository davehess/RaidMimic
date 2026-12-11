#pragma once
// Pure helpers for QuarmChar-Exporter: no Windows/game headers, so they can be unit
// tested on the host (see tests/test_export_util.cpp).
#include <cctype>
#include <cstdint>
#include <string>

namespace QuarmCharExporter {
namespace Util {

// Standard zlib-compatible CRC-32 (same result as miniz mz_crc32(MZ_CRC32_INIT, ...)
// used by the /outputfile quarmy checksum). Check vector:
// crc32("123456789") == 0xCBF43926.
inline uint32_t crc32(const unsigned char *data, size_t len) {
  uint32_t crc = 0xFFFFFFFFu;
  for (size_t n = 0; n < len; ++n) {
    crc ^= static_cast<uint32_t>(data[n]);
    for (int k = 0; k < 8; ++k) {
      const uint32_t mask = (crc & 1u) ? 0xEDB88320u : 0u;
      crc = (crc >> 1) ^ mask;
    }
  }
  return crc ^ 0xFFFFFFFFu;
}

// Heuristic for the Keys section's name fallback: true when the word "key"
// appears as its own word in an item name (so "Key to Sebilis" and
// "Sebilis Key" match, but "Monkey Paw" and "Lockkey" do not).
inline bool name_looks_like_key(const std::string &name) {
  std::string lower;
  lower.reserve(name.size());
  for (unsigned char ch : name) lower += static_cast<char>(std::tolower(ch));
  size_t pos = 0;
  while ((pos = lower.find("key", pos)) != std::string::npos) {
    const bool before_ok = (pos == 0) || !std::isalpha(static_cast<unsigned char>(lower[pos - 1]));
    const size_t after = pos + 3;
    const bool after_ok = (after >= lower.size()) || !std::isalpha(static_cast<unsigned char>(lower[after]));
    if (before_ok && after_ok) return true;
    pos = after;
  }
  return false;
}

// Make a user-supplied #export filename safe to use as a bare filename in the
// game directory: keeps [A-Za-z0-9 _-.], replaces everything else with '_',
// drops leading dots. Returns "" when nothing usable remains.
inline std::string sanitize_filename(const std::string &in) {
  std::string out;
  for (unsigned char ch : in) {
    if ((ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9') || ch == ' ' ||
        ch == '_' || ch == '-')
      out += static_cast<char>(ch);
    else if (ch == '.')
      out += '.';
    else
      out += '_';
  }
  while (!out.empty() && out.front() == '.') out.erase(out.begin());
  while (!out.empty() && out.back() == '.') out.pop_back();
  return out;
}

// Replace tab/CR/LF with spaces so captured chat lines cannot break the TSV file.
inline std::string sanitize_tsv_cell(const std::string &in) {
  std::string out = in;
  for (char &ch : out) {
    if (ch == '\t' || ch == '\r' || ch == '\n') ch = ' ';
  }
  return out;
}

}  // namespace Util
}  // namespace QuarmCharExporter
