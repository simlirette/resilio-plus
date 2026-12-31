"""
VDOT calculator - Core VDOT calculation logic.

Implements VDOT (V-dot-O2-max) calculations based on race performance and
training pace generation based on Jack Daniels' methodology.
"""

from resilio.schemas.vdot import (
    RaceDistance,
    VDOTResult,
    TrainingPaces,
    RaceEquivalents,
    SixSecondRulePaces,
    ConfidenceLevel,
    PaceUnit,
)
from resilio.core.vdot.tables import (
    RACE_DISTANCE_KM,
    VDOT_BY_VALUE,
    VDOT_MAX,
    VDOT_MIN,
    race_seconds,
    vdot_from_race,
)


# ============================================================
# VDOT CALCULATION FROM RACE PERFORMANCE
# ============================================================


def calculate_vdot(race_distance: RaceDistance, race_time_seconds: int) -> VDOTResult:
    """Calculate VDOT from race performance.

    Published Daniels-Gilbert equations, rounded to a whole VDOT and kept within 30-85.

    Args:
        race_distance: Race distance (mile, 5K, 10K, half, marathon)
        race_time_seconds: Race time in seconds

    Returns:
        VDOTResult with calculated VDOT and metadata

    Raises:
        ValueError: If race time is invalid or out of reasonable range
    """
    if race_time_seconds <= 0:
        raise ValueError(f"Race time must be positive, got {race_time_seconds}")

    exact = vdot_from_race(RACE_DISTANCE_KM[race_distance], race_time_seconds)
    vdot_final = max(VDOT_MIN, min(VDOT_MAX, round(exact)))

    # Format race time
    formatted_time = format_time_seconds(race_time_seconds)

    return VDOTResult(
        vdot=vdot_final,
        source_race=race_distance,
        source_time_seconds=race_time_seconds,
        source_time_formatted=formatted_time,
        confidence=ConfidenceLevel.HIGH,  # Default high, caller can adjust
    )


# ============================================================
# TRAINING PACE CALCULATION
# ============================================================


def calculate_training_paces(vdot: int, unit: PaceUnit = PaceUnit.MIN_PER_KM) -> TrainingPaces:
    """Calculate all training pace zones from VDOT.

    Args:
        vdot: VDOT value (30-85)
        unit: Pace unit (min/km or min/mile)

    Returns:
        TrainingPaces with all pace zones

    Raises:
        ValueError: If VDOT is out of valid range
    """
    if vdot < 30 or vdot > 85:
        raise ValueError(f"VDOT must be between 30 and 85, got {vdot}")

    entry = VDOT_BY_VALUE[round(vdot)]

    return TrainingPaces(
        vdot=entry.vdot,
        unit=unit,
        easy_pace_range=(entry.easy_min_sec_per_km, entry.easy_max_sec_per_km),
        marathon_pace_range=(entry.marathon_min_sec_per_km, entry.marathon_max_sec_per_km),
        threshold_pace_range=(entry.threshold_min_sec_per_km, entry.threshold_max_sec_per_km),
        interval_pace_range=(entry.interval_min_sec_per_km, entry.interval_max_sec_per_km),
        repetition_pace_range=(entry.repetition_min_sec_per_km, entry.repetition_max_sec_per_km),
    )


# ============================================================
# RACE TIME PREDICTIONS
# ============================================================


def calculate_race_equivalents(
    race_distance: RaceDistance, race_time_seconds: int
) -> RaceEquivalents:
    """Predict equivalent race times for other distances.

    Uses the race's exact VDOT (not the rounded one), so the source distance gives back the source time.

    Args:
        race_distance: Source race distance
        race_time_seconds: Source race time in seconds

    Returns:
        RaceEquivalents with predictions for all distances
    """
    # Calculate VDOT from race performance
    vdot_result = calculate_vdot(race_distance, race_time_seconds)
    exact = vdot_from_race(RACE_DISTANCE_KM[race_distance], race_time_seconds)
    exact = max(VDOT_MIN, min(VDOT_MAX, exact))
    predictions = {
        dist: format_time_seconds(round(race_seconds(exact, km))) for dist, km in RACE_DISTANCE_KM.items()
    }

    return RaceEquivalents(
        vdot=vdot_result.vdot,
        source_race=race_distance,
        source_time_formatted=vdot_result.source_time_formatted,
        confidence=vdot_result.confidence,
        predictions=predictions,
    )


# ============================================================
# SIX-SECOND RULE (FOR NOVICES)
# ============================================================


def apply_six_second_rule(mile_time_seconds: int) -> SixSecondRulePaces:
    """Apply 6-second rule for novice runners without recent race times.

    Rule: R-pace = mile pace, I-pace = R + 6s/400m, T-pace = I + 6s/400m
    Note: Use 7-8 seconds for VDOT 40-50 range.

    Args:
        mile_time_seconds: Mile race time in seconds

    Returns:
        SixSecondRulePaces with estimated training paces
    """
    if mile_time_seconds <= 0:
        raise ValueError("Mile time must be positive")

    # Calculate R-pace (mile pace = 400m pace × 4)
    # Mile = 1609m ≈ 4 × 400m
    r_pace_400m = mile_time_seconds // 4

    # Estimate VDOT range from mile time to determine adjustment
    # Quick lookup to estimate VDOT
    try:
        vdot_result = calculate_vdot(RaceDistance.MILE, mile_time_seconds)
        vdot_est = vdot_result.vdot
    except Exception:
        vdot_est = 45  # Default mid-range

    # Determine adjustment (6, 7, or 8 seconds)
    if 40 <= vdot_est <= 50:
        adjustment = 7  # Use 7 for VDOT 40-50 range
    elif vdot_est < 40:
        adjustment = 8  # Use 8 for slower runners
    else:
        adjustment = 6  # Use 6 for faster runners

    i_pace_400m = r_pace_400m + adjustment
    t_pace_400m = i_pace_400m + adjustment

    # Estimate VDOT range
    vdot_min = max(30, vdot_est - 2)
    vdot_max = min(85, vdot_est + 2)

    return SixSecondRulePaces(
        source_mile_time_seconds=mile_time_seconds,
        source_mile_time_formatted=format_time_seconds(mile_time_seconds),
        r_pace_400m=r_pace_400m,
        i_pace_400m=i_pace_400m,
        t_pace_400m=t_pace_400m,
        adjustment_seconds=adjustment,
        estimated_vdot_range=(vdot_min, vdot_max),
    )


# ============================================================
# HELPER FUNCTIONS
# ============================================================


def format_time_seconds(seconds: int) -> str:
    """Format time in seconds to HH:MM:SS or MM:SS string.

    Args:
        seconds: Time in seconds

    Returns:
        Formatted time string

    Examples:
        >>> format_time_seconds(150)
        '2:30'
        >>> format_time_seconds(3665)
        '1:01:05'
    """
    hours = seconds // 3600
    minutes = (seconds % 3600) // 60
    secs = seconds % 60

    if hours > 0:
        return f"{hours}:{minutes:02d}:{secs:02d}"
    else:
        return f"{minutes}:{secs:02d}"


def parse_time_string(time_str: str) -> int:
    """Parse time string (HH:MM:SS or MM:SS) to seconds.

    Args:
        time_str: Time string in format "MM:SS" or "HH:MM:SS"

    Returns:
        Time in seconds

    Raises:
        ValueError: If time string is invalid

    Examples:
        >>> parse_time_string("2:30")
        150
        >>> parse_time_string("1:01:05")
        3665
    """
    try:
        parts = time_str.strip().split(":")
        if len(parts) == 2:
            # MM:SS
            minutes, seconds = map(int, parts)
            return minutes * 60 + seconds
        elif len(parts) == 3:
            # HH:MM:SS
            hours, minutes, seconds = map(int, parts)
            return hours * 3600 + minutes * 60 + seconds
        else:
            raise ValueError(f"Invalid time format: {time_str}")
    except (ValueError, AttributeError) as e:
        raise ValueError(f"Invalid time string '{time_str}': {e}")
