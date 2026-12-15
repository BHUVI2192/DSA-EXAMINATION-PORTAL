// Default starter templates. A question may override them with Question.starterCode = { c, cpp, java, python }.
const DEFAULT_STARTER = {
  c: `#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int main(void) {
    // Read input from stdin (scanf) and print the answer to stdout (printf)

    return 0;
}
`,
  cpp: `#include <bits/stdc++.h>
using namespace std;

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    // Read input from cin and print the answer to cout

    return 0;
}
`,
  java: `import java.util.*;
import java.io.*;

public class Main {
    public static void main(String[] args) throws IOException {
        Scanner sc = new Scanner(System.in);
        // Read input using sc and print the answer using System.out

    }
}
`,
  python: `import sys

def main():
    data = sys.stdin.read().split()
    # Parse 'data' (or use input()) and print the answer

main()
`,
};

function starterFor(question) {
  const custom = question.starterCode && typeof question.starterCode === 'object' ? question.starterCode : {};
  const out = {};
  for (const lang of question.languages) out[lang] = custom[lang] || DEFAULT_STARTER[lang] || '';
  return out;
}

module.exports = { DEFAULT_STARTER, starterFor };
