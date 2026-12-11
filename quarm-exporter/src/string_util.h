#pragma once
// Trimmed copy of string_util.h (MIT, see ../LICENSE). The tryParse()
// helpers were dropped: they reported errors through QuarmCharExporter::Game::print_chat(),
// which this standalone plugin deliberately does not depend on.
#include <string>
#include <vector>

namespace QuarmCharExporter {
namespace String {
std::string trim_and_reduce_spaces(const std::string &input);
bool compare_insensitive(const std::string &str1, const std::string &str2);
std::vector<std::string> split(const std::string &str, const std::string &delim);
}  // namespace String
}  // namespace QuarmCharExporter
