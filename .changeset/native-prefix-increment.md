---
'@pyreon/native-compiler': patch
---

On iOS and Android, a prefix `++i` / `--i` read as a value now gives the stepped value. It used to be compiled exactly like the postfix `i++`, so `const b = ++i`, `xs[++i]`, `while (++i < n)` and `f(++i)` read the value before the step, with no warning (#5287). On iOS, an increment inside a statement condition (`while (i++ < n)`) also did not build; it does now.
