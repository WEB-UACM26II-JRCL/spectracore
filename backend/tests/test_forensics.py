import math
import struct
import tempfile
import unittest
from pathlib import Path
from app.db.database import init_db
from app.services.bundler import build_project_zip
from app.services.forensics import analyze_wav_bytes


def make_test_wav(sample_rate: int = 48000, duration_sec: float = 0.5, clip: bool = False) -> bytes:
    num_frames = int(sample_rate * duration_sec)
    samples = bytearray()
    for i in range(num_frames):
        val = 1.5 if (clip and 100 <= i < 120) else 0.5 * math.sin(2.0 * math.pi * 1000.0 * i / sample_rate)
        pcm = int(round(max(-1.0, min(1.0, val)) * 32767))
        samples.extend(struct.pack("<h", pcm))
    data_size = len(samples)
    header = struct.pack(
        "<4sI4s4sIHHIIHH4sI",
        b"RIFF", 36 + data_size, b"WAVE", b"fmt ", 16, 1, 1, sample_rate, sample_rate * 2, 2, 16, b"data", data_size,
    )
    return header + bytes(samples)


class TestSpectraCoreBackend(unittest.TestCase):
    def test_sqlite_wal_mode(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(init_db(Path(tmp) / "test.db"), "wal")

    def test_forensics_clean_and_clipping(self) -> None:
        res_clean = analyze_wav_bytes(make_test_wav(clip=False), "clean.wav")
        self.assertEqual(res_clean["sample_rate"], 48000)
        self.assertEqual(res_clean["clipping_events"], 0)
        self.assertEqual(len(res_clean["sha256"]), 64)

        res_clip = analyze_wav_bytes(make_test_wav(clip=True), "clipped.wav")
        self.assertGreaterEqual(res_clip["clipping_events"], 1)
        self.assertGreaterEqual(res_clip["max_clip_run"], 10)
        self.assertEqual(res_clip["verdict"], "ANOMALIES_DETECTED")

    def test_forensics_rejects_corrupt_header(self) -> None:
        with self.assertRaises(ValueError):
            analyze_wav_bytes(b"NOT_A_WAV_FILE_AT_ALL" * 4)

    def test_zip_bundler(self) -> None:
        proj = {
            "id": "p1", "name": "Demo", "source_type": "synthetic_demo", "sample_rate": 48000,
            "channels": 2, "duration_sec": 8.0, "eq_low_db": 0, "eq_mid_db": 0, "eq_high_db": 0,
            "wiener_enabled": True, "wiener_alpha": 1.8, "wiener_beta": 0.05, "spectral_edits": [],
        }
        self.assertTrue(build_project_zip(proj, None).startswith(b"PK"))


if __name__ == "__main__":
    unittest.main()
