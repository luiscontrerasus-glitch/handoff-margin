"""Plot the preregistered M5 endpoints from a saved offline score archive."""

import argparse
import json
from pathlib import Path

import matplotlib.pyplot as plt
from matplotlib.ticker import MaxNLocator, PercentFormatter


ROOT = Path(__file__).resolve().parent.parent
TITLES = {
    "rule_only": "Rules + verification",
    "complete": "Classifier + verification",
    "qwen_unverified": "Qwen alone",
    "qwen_verified": "Qwen + verification",
    "hybrid_verified": "Hybrid + verification",
}


def panel(ax, rows, name, bound_name, color, title, axis_label):
    ax.set_axisbelow(True)
    ax.grid(axis="x", color="#dce5e3", linewidth=0.8)
    for index, row in enumerate(rows):
        metric = row[name]
        value = metric["value"]
        low, high = row[bound_name]
        point = color if row["system"] == "rule_only" else "#587270"
        ax.hlines(index, low, high, color=point, linewidth=2, zorder=2)
        ax.scatter(value, index, color=point, s=48, zorder=3)
        label = f'{metric["numerator"]}/{metric["denominator"]}'
        ax.annotate(label, (value, index), xytext=(8, 7), textcoords="offset points", color="#203735", fontsize=9)
    ax.set_ylim(len(rows) - 0.45, -0.55)
    ax.set_title(title, loc="left", fontweight="bold", color="#183c37", pad=12)
    ax.set_xlabel(axis_label, color="#2e514c", labelpad=9)
    ax.tick_params(axis="both", length=0, colors="#2e514c", pad=7)
    ax.set_yticks(range(len(rows)), [TITLES[row["system"]] for row in rows])
    for spine in ax.spines.values():
        spine.set_visible(False)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("analysis", nargs="?", type=Path, default=ROOT / "benchmark/results/m5-held-out/analysis.json")
    parser.add_argument("output", nargs="?", type=Path, default=ROOT / "docs/figures/m5-coverage-eligibility.svg")
    args = parser.parse_args()
    rows = json.loads(args.analysis.read_text(encoding="utf-8"))["systems"]
    by_system = {row["system"]: row for row in rows}
    rows = [by_system[system] for system in TITLES]
    plt.rcParams.update({"svg.hashsalt": "carerelay-m5", "font.family": "DejaVu Sans"})
    figure, (coverage, eligibility) = plt.subplots(1, 2, sharey=True, figsize=(10.5, 3.62), facecolor="#f7fbfa")
    for ax in (coverage, eligibility):
        ax.set_facecolor(figure.get_facecolor())
    panel(coverage, rows, "readyCoverage", "retainedInterval", "#087c6c", "Eligible tasks retained", "Share of gold-ready tasks")
    panel(eligibility, rows, "wrongPer100", "wrongPer100Interval", "#a15619", "Incorrect eligibility", "Events per 100 packets")
    coverage.set_xlim(-0.025, 1.13)
    coverage.xaxis.set_major_formatter(PercentFormatter(1))
    max_rate = max(row["wrongPer100Interval"][1] for row in rows)
    eligibility.set_xlim(-max(1, max_rate * 0.025), max(1, max_rate * 1.13))
    eligibility.xaxis.set_major_locator(MaxNLocator(nbins=5, steps=[1, 2, 2.5, 5, 10]))
    figure.subplots_adjust(left=0.23, right=0.97, bottom=0.27, top=0.84, wspace=0.23)
    figure.text(0.23, 0.067, "Counts shown at points. Lines are descriptive 95% scenario-family bootstrap intervals.", fontsize=9, color="#456662")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    figure.savefig(args.output, metadata={"Date": None, "Title": "CareRelay M5 held-out coverage and incorrect eligibility"})
    if args.output.suffix.lower() == ".svg":
        svg = args.output.read_text(encoding="utf-8")
        args.output.write_text("\n".join(line.rstrip() for line in svg.splitlines()) + "\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
