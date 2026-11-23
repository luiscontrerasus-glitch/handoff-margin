"""Draw the preregistered v2/v3 comparison from the saved synthetic study."""

import json
import sys
from pathlib import Path

import matplotlib.pyplot as plt
from matplotlib.ticker import MaxNLocator


ROOT = Path(__file__).resolve().parent.parent


def plot(metrics_path, output):
    report = json.loads(metrics_path.read_text(encoding="utf-8"))
    results = {row["system"]: row["metrics"] for row in report["systems"]}
    paired = [results["v2_rules"], results["v3_rules"]]
    plt.rcParams.update({"svg.hashsalt": "carerelay-m56-frozen", "font.family": "DejaVu Sans"})
    fig, axes = plt.subplots(1, 2, figsize=(9.6, 3.65), facecolor="#f8fbfa")
    brief = [
        ("retained", "Eligible tasks retained", "gold-ready tasks"),
        ("wrongEligiblePer100", "Incorrectly eligible outputs", "synthetic packets"),
    ]
    colors = ["#597b77", "#086b61"]
    for ax, (key, name, unit) in zip(axes, brief):
        values = [item[key]["numerator"] for item in paired]
        denominator = paired[0][key]["denominator"]
        ax.set_facecolor(fig.get_facecolor())
        ax.set_axisbelow(True)
        ax.grid(axis="x", color="#dde8e6", linewidth=.8)
        ax.barh([0, 1], values, color=colors, height=.45)
        ax.set_yticks([0, 1], ["v2 rules", "v3 rules"])
        ax.invert_yaxis()
        ax.set_xlim(0, (max(values + ([denominator] if key == "retained" else [2]))) * 1.22)
        ax.xaxis.set_major_locator(MaxNLocator(nbins=5, integer=True))
        ax.tick_params(axis="both", colors="#324e49", length=0, pad=8)
        for spine in ax.spines.values():
            spine.set_visible(False)
        for index, number in enumerate(values):
            label = f"{number}/{denominator}" if key == "retained" else str(number)
            ax.annotate(label, (number, index), xytext=(6, 0), textcoords="offset points", va="center", fontweight="bold", color="#213a36")
        ax.set_title(name, loc="left", pad=15, fontweight="bold", color="#163d36")
        ax.set_xlabel(f"Count · {denominator} {unit}", labelpad=9, color="#324e49")
    fig.subplots_adjust(left=.13, right=.97, top=.76, bottom=.30, wspace=.48)
    fig.text(.13, .92, "Frozen comparison on the new M5.6 synthetic cohort", fontsize=16, color="#163d36", fontweight="bold")
    fig.text(.13, .075, "Same packets for both systems. Incorrect eligibility counts outputs, with multiple events possible per packet.",
             fontsize=8.6, color="#456760")
    output.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(output, metadata={"Date": None, "Title": "CareRelay M5.6 frozen v2 and v3 comparison"})
    if output.suffix.lower() == ".svg":
        svg = output.read_text(encoding="utf-8")
        output.write_text("\n".join(line.rstrip() for line in svg.splitlines()) + "\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    metrics = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "benchmark/results/m56-new-cohort/metrics.json"
    target = Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / "docs/figures/m56-frozen-comparison.svg"
    plot(metrics, target)
