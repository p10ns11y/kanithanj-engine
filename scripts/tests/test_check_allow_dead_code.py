"""check-allow-dead-code.py fails on planted allow or expect attributes and passes a clean tree."""
import os
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
CHECK = os.path.join(os.path.dirname(HERE), "check-allow-dead-code.py")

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
)


def run_on(source):
    d = tempfile.mkdtemp()
    os.makedirs(os.path.join(d, "src"))
    with open(os.path.join(d, "src", "lib.rs"), "w", encoding="utf-8") as f:
        f.write(source)
    return subprocess.run([sys.executable, CHECK, d], capture_output=True, text=True)


class CheckAllowDeadCode(unittest.TestCase):
    def test_each_planted_form_fails(self):
        for name, source in PLANTED.items():
            with self.subTest(form=name):
                r = run_on(source)
                self.assertEqual(r.returncode, 1, name + ": " + r.stdout + r.stderr)
                self.assertIn("src/lib.rs:1", r.stdout)

    def test_clean_tree_passes(self):
        r = run_on(CLEAN)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("0 hit(s)", r.stdout)


if __name__ == "__main__":
    unittest.main()
