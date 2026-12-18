import katex from "katex";

export const LATEX_TO_UNICODE: Record<string, string> = {
  "\\alpha": "α", "\\beta": "β", "\\gamma": "γ", "\\delta": "δ", "\\epsilon": "ε",
  "\\zeta": "ζ", "\\eta": "η", "\\theta": "θ", "\\iota": "ι", "\\kappa": "κ",
  "\\lambda": "λ", "\\mu": "μ", "\\nu": "ν", "\\xi": "ξ", "\\pi": "π",
  "\\rho": "ρ", "\\sigma": "σ", "\\tau": "τ", "\\upsilon": "υ", "\\phi": "φ",
  "\\chi": "χ", "\\psi": "ψ", "\\omega": "ω", "\\Gamma": "Γ", "\\Delta": "Δ",
  "\\Theta": "Θ", "\\Lambda": "Λ", "\\Xi": "Ξ", "\\Pi": "Π", "\\Sigma": "Σ",
  "\\Phi": "Φ", "\\Psi": "Ψ", "\\Omega": "Ω", "\\infty": "∞", "\\pm": "±",
  "\\neq": "≠", "\\approx": "≈", "\\le": "≤", "\\ge": "≥", "\\cdot": "·",
  "\\times": "×", "\\div": "÷", "\\sqrt": "√", "\\int": "∫", "\\sum": "∑",
  "\\prod": "∏", "\\subset": "⊂", "\\supset": "⊃", "\\in": "∈", "\\forall": "∀",
  "\\exists": "∃", "\\nabla": "∇", "\\partial": "∂", "\\to": "→", "\\leftarrow": "←",
  "\\rightarrow": "→", "\\uparrow": "↑", "\\downarrow": "↓", "\\leftrightarrow": "↔",
  "\\Rightarrow": "⇒", "\\Leftarrow": "⇐", "\\Leftrightarrow": "⇔",
  "\\circ": "∘", "\\degree": "°",
};

const SUPERS: Record<string, string> = {
  "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹",
  "+": "⁺", "-": "⁻", "=": "⁼", "(": "⁽", ")": "⁾", "n": "ⁿ", "i": "ⁱ",
};

const SUBS: Record<string, string> = {
  "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄", "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉",
  "+": "₊", "-": "₋", "=": "₌", "(": "₍", ")": "₎", "a": "ₐ", "e": "ₑ", "i": "ᵢ", "o": "ₒ", "u": "ᵤ", "x": "ₓ",
};

export function convertLatexToUnicodeText(str: string): string {
  if (!str) return "";
  let res = str;
  // Sort longest keys first so \rightarrow matches before \right etc.
  const entries = Object.entries(LATEX_TO_UNICODE).sort((a, b) => b[0].length - a[0].length);
  for (const [latex, unicode] of entries) {
    res = res.split(latex).join(unicode);
  }
  res = res.replace(/\^([0-9+\-=()ni])/g, (_, c: string) => SUPERS[c] || `^${c}`);
  res = res.replace(/\^\{([0-9+\-=()ni]+)\}/g, (_, seq: string) =>
    seq.split("").map((c) => SUPERS[c] || c).join("")
  );
  res = res.replace(/_([0-9+\-=()aeioux])/g, (_, c: string) => SUBS[c] || `_${c}`);
  res = res.replace(/_\{([0-9+\-=()aeioux]+)\}/g, (_, seq: string) =>
    seq.split("").map((c) => SUBS[c] || c).join("")
  );
  return res;
}

export function renderKatexHtml(latex: string, strict = false): { html: string; error: string | null } {
  const raw = latex.trim();
  if (!raw) return { html: "", error: null };
  try {
    let html = "";
    if (raw.includes("$$")) {
      html = raw.replace(/\$\$(.+?)\$\$/gs, (_, m: string) =>
        katex.renderToString(m, { displayMode: true, throwOnError: strict })
      );
    } else if (raw.includes("$")) {
      html = raw.replace(/\$(.+?)\$/g, (_, m: string) =>
        katex.renderToString(m, { displayMode: false, throwOnError: strict })
      );
    } else {
      html = katex.renderToString(raw, { displayMode: true, throwOnError: strict });
    }
    return { html, error: null };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const escaped = convertLatexToUnicodeText(raw)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
    return {
      html: `<span class="font-mono text-sm">${escaped}</span>`,
      error: msg,
    };
  }
}

export interface MathPreset {
  title: string;
  latex: string;
  desc: string;
}

export const MATH_PRESETS: MathPreset[] = [
  { title: "Euler’s Identity", latex: "e^{i\\pi} + 1 = 0", desc: "The most beautiful theorem in mathematics" },
  { title: "Gaussian Normal Integral", latex: "\\int_{-\\infty}^{\\infty} e^{-x^2} dx = \\sqrt{\\pi}", desc: "Foundational probability distribution" },
  { title: "Quadratic Formula", latex: "x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}", desc: "Roots of ax² + bx + c = 0" },
  { title: "Maxwell’s Equations", latex: "\\nabla \\times \\mathbf{E} = -\\frac{\\partial \\mathbf{B}}{\\partial t}", desc: "Faraday’s law of induction" },
  { title: "Fourier Transform", latex: "\\hat{f}(\\xi) = \\int_{-\\infty}^{\\infty} f(x) e^{-2\\pi i x \\xi} dx", desc: "Time to frequency domain" },
  { title: "Schrödinger Equation", latex: "i\\hbar \\frac{\\partial}{\\partial t}\\Psi = \\hat{H}\\Psi", desc: "Quantum state evolution" },
  { title: "Cauchy-Schwarz Inequality", latex: "|\\langle u, v \\rangle|^2 \\le \\langle u, u \\rangle \\cdot \\langle v, v \\rangle", desc: "Vector space inner products" },
  { title: "Taylor Series Expansion", latex: "f(x) = \\sum_{n=0}^{\\infty} \\frac{f^{(n)}(a)}{n!} (x - a)^n", desc: "Polynomial approximation of functions" },
  { title: "Bayes’ Theorem", latex: "P(A \\mid B) = \\frac{P(B \\mid A) P(A)}{P(B)}", desc: "Conditional probability update" },
  { title: "Navier-Stokes Momentum", latex: "\\rho \\left(\\frac{\\partial \\mathbf{u}}{\\partial t} + \\mathbf{u} \\cdot \\nabla \\mathbf{u}\\right) = -\\nabla p + \\mu \\nabla^2 \\mathbf{u}", desc: "Incompressible fluid motion" },
];

export const MATH_SNIPPETS: { label: string; snippet: string }[] = [
  { label: "a/b", snippet: "\\frac{a}{b}" },
  { label: "√x", snippet: "\\sqrt{x}" },
  { label: "∫", snippet: "\\int_{a}^{b} f(x)\\,dx" },
  { label: "∑", snippet: "\\sum_{n=1}^{\\infty} " },
  { label: "lim", snippet: "\\lim_{x \\to \\infty} " },
  { label: "∂/∂x", snippet: "\\frac{\\partial}{\\partial x}" },
  { label: "Matrix", snippet: "\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}" },
  { label: "±", snippet: "\\pm " },
  { label: "∞", snippet: "\\infty" },
  { label: "π", snippet: "\\pi" },
  { label: "θ", snippet: "\\theta" },
  { label: "∇", snippet: "\\nabla" },
];
