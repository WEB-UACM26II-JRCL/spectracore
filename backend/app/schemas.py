from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, model_validator


class SpectralEditIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str | None = None
    label: str = Field(min_length=1, max_length=80)
    t_start: float = Field(ge=0.0)
    t_end: float = Field(gt=0.0)
    f_low_hz: float = Field(ge=0.0, le=96000.0)
    f_high_hz: float = Field(gt=0.0, le=96000.0)
    gain_db: float = Field(ge=-96.0, le=12.0)
    feather_bins: int = Field(default=3, ge=0, le=16)
    enabled: bool = True

    @model_validator(mode="after")
    def validate_bounds(self) -> "SpectralEditIn":
        if self.t_end <= self.t_start:
            raise ValueError("t_end must be greater than t_start")
        if self.f_high_hz <= self.f_low_hz:
            raise ValueError("f_high_hz must be greater than f_low_hz")
        return self


class NoiseRegion(BaseModel):
    model_config = ConfigDict(extra="forbid")
    start_sec: float = Field(ge=0.0)
    end_sec: float = Field(gt=0.0)

    @model_validator(mode="after")
    def validate_range(self) -> "NoiseRegion":
        if self.end_sec <= self.start_sec:
            raise ValueError("end_sec must be greater than start_sec")
        return self


class ProjectCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=120)
    source_type: Literal["synthetic_demo", "uploaded_wav"] = "synthetic_demo"
    demo_seed: int | None = 20261130
    sample_rate: int = Field(ge=8000, le=192000)
    channels: int = Field(ge=1, le=2)
    duration_sec: float = Field(gt=0.0, le=600.0)
    source_sha256: str | None = Field(default=None, max_length=64)
    eq_low_db: float = Field(default=0.0, ge=-24.0, le=24.0)
    eq_mid_db: float = Field(default=0.0, ge=-24.0, le=24.0)
    eq_high_db: float = Field(default=0.0, ge=-24.0, le=24.0)
    wiener_enabled: bool = False
    wiener_alpha: float = Field(default=1.5, ge=0.1, le=5.0)
    wiener_beta: float = Field(default=0.08, ge=0.005, le=0.9)
    noise_region: NoiseRegion | None = None
    spectral_edits: list[SpectralEditIn] = Field(default_factory=list, max_length=64)
