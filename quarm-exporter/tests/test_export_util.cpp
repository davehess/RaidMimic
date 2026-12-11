// Host-side unit tests for the pure helpers in src/export_util.h.
// Build: cmake --build build --target quarmchar_exporter_util_tests && ctest --test-dir build
#include <cassert>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <string>

#include "export_util.h"

using namespace QuarmCharExporter::Util;

static int failures = 0;
#define CHECK(cond)                                                     \
  do {                                                                  \
    if (!(cond)) {                                                      \
      std::printf("FAIL %s:%d  %s\n", __FILE__, __LINE__, #cond);       \
      ++failures;                                                       \
    }                                                                   \
  } while (0)

static uint32_t crc(const char *s) {
  return crc32(reinterpret_cast<const unsigned char *>(s), std::strlen(s));
}

int main() {
  // CRC-32 check vectors (zlib-compatible, same as miniz mz_crc32).
  CHECK(crc("") == 0x00000000u);
  CHECK(crc("123456789") == 0xCBF43926u);
  CHECK(crc("abc") == 0x352441C2u);
  CHECK(crc("The quick brown fox jumps over the lazy dog") == 0x414FA339u);

  // Key-name heuristic: whole word "key" only.
  CHECK(name_looks_like_key("Key to Sebilis"));
  CHECK(name_looks_like_key("Sebilis Key"));
  CHECK(name_looks_like_key("Sharpclaw's Key"));
  CHECK(name_looks_like_key("key"));
  CHECK(name_looks_like_key("KEY OF VEESHAN"));
  CHECK(!name_looks_like_key("Monkey Paw"));       // 'key' inside a word
  CHECK(!name_looks_like_key("Lockkey"));          // no word boundary before
  CHECK(!name_looks_like_key("Donkey Kong"));
  CHECK(!name_looks_like_key("Band of the Howler"));
  CHECK(!name_looks_like_key(""));

  // Filename sanitizing.
  CHECK(sanitize_filename("My Char-Export_host") == "My Char-Export_host");
  CHECK(sanitize_filename("../../evil") == "_.._evil");       // no leading dots, no separators survive
  CHECK(sanitize_filename("a/b\\c:d*e?f\"g<h>i|j") == "a_b_c_d_e_f_g_h_i_j");
  CHECK(sanitize_filename("...") == "");
  CHECK(sanitize_filename("") == "");

  // TSV cells: no tabs/newlines may survive into the export file.
  CHECK(sanitize_tsv_cell("a\tb\nc\rd") == "a b c d");
  CHECK(sanitize_tsv_cell("plain") == "plain");

  if (failures == 0) std::printf("all QuarmCharExporter util tests passed\n");
  return failures ? 1 : 0;
}
