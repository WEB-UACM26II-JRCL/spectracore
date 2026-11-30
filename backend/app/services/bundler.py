import io
import json
import zipfile
from typing import Any


def build_project_zip(project: dict[str, Any], forensic: dict[str, Any] | None) -> bytes:
    mem = io.BytesIO()
    with zipfile.ZipFile(mem, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("project.json", json.dumps(project, indent=2, ensure_ascii=False))
        if forensic:
            zf.writestr("forensic_report.json", json.dumps(forensic, indent=2, ensure_ascii=False))

        lines = [
            f"SpectraCore Bundle — {project['name']}",
            "=" * 50,
            f"Project ID : {project['id']}",
            f"Source Type: {project['source_type']}",
            f"Sample Rate: {project['sample_rate']} Hz | Channels: {project['channels']} | Duration: {project['duration_sec']:.2f} s",
            f"EQ (dB)    : Low {project['eq_low_db']} | Mid {project['eq_mid_db']} | High {project['eq_high_db']}",
            f"Wiener     : {'ON' if project['wiener_enabled'] else 'OFF'} (alpha={project['wiener_alpha']}, beta={project['wiener_beta']})",
            f"Masks      : {len(project.get('spectral_edits', []))}",
        ]
        if forensic:
            lines += [
                "",
                "Forensic Audit:",
                f"  SHA-256 : {forensic['sha256']}",
                f"  Verdict : {forensic['verdict']}",
                f"  Cutoff  : {forensic['estimated_cutoff_hz']} Hz",
            ]
        zf.writestr("README_REPORT.txt", "\n".join(lines) + "\n")
    return mem.getvalue()
