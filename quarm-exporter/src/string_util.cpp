// Trimmed copy of string_util.cpp (MIT, see ../LICENSE); see string_util.h.
#include "string_util.h"

#include <algorithm>

namespace QuarmCharExporter {
namespace String {
std::string trim_and_reduce_spaces(const std::string &input) {
  std::string result;
  bool inSpace = false;

  auto start = std::find_if_not(input.begin(), input.end(), [](unsigned char ch) { return std::isspace(ch); });
  if (start == input.end()) return "";

  auto end = std::find_if_not(input.rbegin(), input.rend(), [](unsigned char ch) { return std::isspace(ch); }).base();

  for (auto it = start; it != end; ++it) {
    if (std::isspace(*it)) {
      if (!inSpace) {
        result += ' ';
        inSpace = true;
      }
    } else {
      result += *it;
      inSpace = false;
    }
  }
  return result;
}

bool compare_insensitive(const std::string &str1, const std::string &str2) {
  if (str1.length() != str2.length()) return false;
  std::string str1Lower = str1;
  std::string str2Lower = str2;
  std::transform(str1Lower.begin(), str1Lower.end(), str1Lower.begin(),
                 [](unsigned char ch) { return static_cast<char>(std::tolower(ch)); });
  std::transform(str2Lower.begin(), str2Lower.end(), str2Lower.begin(),
                 [](unsigned char ch) { return static_cast<char>(std::tolower(ch)); });
  return str1Lower == str2Lower;
}

std::vector<std::string> split(const std::string &str, const std::string &delim) {
  std::vector<std::string> tokens;
  size_t start = 0, end = 0;
  std::string trimmed = trim_and_reduce_spaces(str);
  while ((end = trimmed.find(delim, start)) != std::string::npos) {
    tokens.push_back(trimmed.substr(start, end - start));
    start = end + delim.length();
  }
  tokens.push_back(trimmed.substr(start));
  return tokens;
}
}  // namespace String
}  // namespace QuarmCharExporter
