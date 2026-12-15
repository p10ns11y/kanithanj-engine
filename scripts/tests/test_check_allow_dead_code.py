"""check-allow-dead-code.py fails on planted allow or expect attributes and passes clean trees."""
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
CHECK = os.path.join(os.path.dirname(HERE), "check-allow-dead-code.py")
ROOT = os.path.dirname(os.path.dirname(HERE))
REAL_FILE = os.path.join("crates", "autoapply", "tests", "submit_needs_approval.rs")

PLANTED = {
    "allow_warnings": "#[allow(warnings)]\nfn a() {}\n",
    "inner_allow_warnings": "#![allow(warnings)]\nfn a() {}\n",
    "expect_dead_code": "#[expect(dead_code)]\nfn a() {}\n",
    "expect_unused": "#[expect(unused)]\nfn a() {}\n",
    "inner_expect_dead_code": "#![expect(dead_code)]\nfn a() {}\n",
    "expect_unused_imports": "#[expect(unused_imports)]\nuse std::fmt;\n",
    "expect_warnings": "#[expect(warnings)]\nfn a() {}\n",
    "cfg_attr_expect_dead_code": "#[cfg_attr(test, expect(dead_code))]\nfn a() {}\n",
    "cfg_attr_expect_unused": "#[cfg_attr(test, expect(unused))]\nfn a() {}\n",
    "cfg_attr_allow_warnings": "#[cfg_attr(test, allow(warnings))]\nfn a() {}\n",
    "cfg_attr_expect_warnings": "#[cfg_attr(all(test, unix), expect(warnings))]\nfn a() {}\n",
    "inner_cfg_attr_expect_dead_code": "#![cfg_attr(test, expect(dead_code))]\nfn a() {}\n",
    "spaced": "# [ expect ( dead_code ) ]\nfn a() {}\n",
    "inner_spaced_warnings": "#! [ allow( warnings ) ]\nfn a() {}\n",
    "multi_line_expect": "#[expect(\n    dead_code,\n    reason = \"later\"\n)]\nfn a() {}\n",
    "multi_line_cfg_attr": "#[cfg_attr(\n    test,\n    expect(\n        unused\n    )\n)]\nfn a() {}\n",
    "path_qualified": "#[expect(rustc::dead_code)]\nfn a() {}\n",
    "old_allow_dead_code": "#[allow(dead_code)]\nfn a() {}\n",
    "old_inner_allow_unused": "#![allow(unused)]\nfn a() {}\n",
    "old_cfg_attr_allow_dead_code": "#[cfg_attr(test, allow(dead_code))]\nfn a() {}\n",
    # Char and byte-char literals holding a quote, before the planted attribute.
    "after_quote_char": "fn q() -> char { '\"' }\n#[allow(dead_code)]\nfn a() {}\nconst S: &str = \"x\";\n",
    "after_quote_byte_char": "const Q: u8 = b'\"';\n#[expect(unused)]\nfn a() {}\nconst S: &[u8] = b\"x\";\n",
    "after_escaped_quote_char": "fn q() -> char { '\\'' }\nfn r() -> char { '\\\\' }\n#[allow(warnings)]\nfn a() {}\nconst S: &str = \"x\";\n",
    "after_escaped_quote_byte_char": "const Q: u8 = b'\\'';\nconst R: u8 = b'\\\\';\n#[expect(dead_code)]\nfn a() {}\nconst S: &[u8] = b\"x\";\n",
    # Lifetimes are not char literals.
    "after_lifetimes": "fn f<'a>(x: &'a str) -> &'a str { x }\nfn g<T: 'static>(t: T) -> T { t }\n#[allow(dead_code)]\nfn a() {}\n",
    "lifetime_then_quote_char": "fn f<'a>(x: &'a str) -> char { let _ = x; '\"' }\n#[expect(warnings)]\nfn a() {}\n",
    # Whitespace and newlines between # and ! in inner attributes.
    "inner_hash_space_bang": "# ! [ expect ( warnings ) ]\nfn a() {}\n",
    "inner_hash_space_bang_allow": "# ! [allow(dead_code)]\nfn a() {}\n",
    "inner_hash_newline_bang": "#\n![allow(unused)]\nfn a() {}\n",
    "inner_hash_newline_bang_cfg_attr": "#\n!\n[cfg_attr(test, expect(dead_code))]\nfn a() {}\n",
    # Raw-identifier lint names.
    "raw_ident_allow_dead_code": "#[allow(r#dead_code)]\nfn a() {}\n",
    "raw_ident_expect_unused": "#[expect(r#unused)]\nfn a() {}\n",
    "raw_ident_inner_warnings": "#![allow(r#warnings)]\nfn a() {}\n",
    "raw_ident_cfg_attr": "#[cfg_attr(test, expect(r#unused_imports))]\nuse std::fmt;\n",
}

CLEAN = (
    "//! allow(dead_code) in a doc comment\n"
    "// #[expect(unused)]\n"
    "/* #![allow(warnings)] */\n"
    "#[allow(clippy::too_many_arguments)]\n"
    "#[expect(clippy::needless_return)]\n"
    'const S: &str = "#[allow(dead_code)]";\n'
    'const R: &str = r#"#![expect(warnings)]"#;\n'
    "#[deny(dead_code)]\n#[forbid(unused)]\n#[warn(warnings)]\n"
    "fn a() {}\n"
    "fn q() -> char { '\"' }\n"
    "const B: u8 = b'\"';\n"
    "fn e() -> char { '\\'' }\n"
    "fn f<'a, 'b>(x: &'a str, y: &'b str) -> &'a str where 'b: 'a { let _ = y; x }\n"
    "'outer: loop { break 'outer; }\n"
    "fn raw() { let r#type = 1; let _ = r#type; }\n"
    "#![deny(warnings)]\n"
    "#[deny(r#dead_code)]\n"
)

CLEAN_REAL_SHAPES = (
    "fn assigned(line: &str) -> &str {\n"
    "    line.trim().trim_matches('\"')\n"
    "}\n"
    "\n"
    "#[test]\n"
    "fn t() {\n"
    "    assert_eq!(assigned(\"a\"), \"a\");\n"
    "}\n"
)


def run_check(root):
    return subprocess.run([sys.executable, CHECK, root], capture_output=True, text=True)


class CheckAllowDeadCode(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        os.makedirs(os.path.join(self.tmp.name, "src"))

    def write(self, source, rel=os.path.join("src", "lib.rs")):
        path = os.path.join(self.tmp.name, rel)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            f.write(source)

    def test_each_planted_form_fails(self):
        for name, source in PLANTED.items():
            with self.subTest(form=name):
                self.write(source)
                r = run_check(self.tmp.name)
                self.assertEqual(r.returncode, 1, name + ": " + r.stdout + r.stderr)
                self.assertIn("src/lib.rs:", r.stdout)

    def test_clean_tree_passes(self):
        self.write(CLEAN)
        r = run_check(self.tmp.name)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("0 hit(s)", r.stdout)

    def test_clean_quote_char_shape_passes(self):
        self.write(CLEAN_REAL_SHAPES)
        r = run_check(self.tmp.name)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_real_tree_passes(self):
        r = run_check(ROOT)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("0 hit(s)", r.stdout)

    def test_planted_after_quote_char_in_real_file(self):
        real = os.path.join(ROOT, REAL_FILE)
        with open(real, encoding="utf-8") as f:
            lines = f.read().split("\n")
        self.assertIn("trim_matches('\"')", "\n".join(lines[:200]))
        # Insert after the #[test] that follows the trim_matches('\"') line.
        start = next(i for i, l in enumerate(lines) if "trim_matches('\"')" in l)
        at = next(i for i in range(start, len(lines)) if lines[i].strip() == "#[test]")
        lines.insert(at + 1, "#[allow(dead_code)] fn hidden_dead() {}")
        shutil.copytree(
            os.path.join(ROOT, "crates"),
            os.path.join(self.tmp.name, "crates"),
            ignore=shutil.ignore_patterns("target"),
        )
        self.write("\n".join(lines), REAL_FILE)
        r = run_check(self.tmp.name)
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn(REAL_FILE + ":" + str(at + 2) + ":", r.stdout)


if __name__ == "__main__":
    unittest.main()
