"""Static knowledge about the network that the timetable files don't carry.

The timetable itself (stations, trains, stop times, coordinates, platform counts) comes from the
official WR and CR timetables, via the Mumbai Data Atlas (see db/build_db.py).

Station weights drive the rule-based crowd model:
  res  how many people start a trip towards the city here (homes)
  biz  how many people end a city-bound trip here (offices, interchanges)
They are informed by published footfall (Thane ~6.5 lakh/day and Andheri ~6 lakh/day in an MRVC
survey, Borivali ~2.9 lakh/day; Thane, Kalyan and Dadar top Indian Railways' annual footfall list)
and by where the offices are. Stations not listed get defaults by distance from the city.
"""

LINES = ["Western", "Central Main", "Harbour", "Trans-Harbour", "Port Line"]
LINE_SHORT = {"Western": "WR", "Central Main": "CR", "Harbour": "HR", "Trans-Harbour": "THB", "Port Line": "PORT"}

# Overall passenger volume of each corridor relative to the Western line.
LINE_VOLUME = {"Western": 1.0, "Central Main": 1.05, "Harbour": 0.9, "Trans-Harbour": 0.75, "Port Line": 0.45}

# City-end termini: "up" means towards these.
CITY_TERMINI = {"CCG": (18.935480, 72.827174), "CSMT": (18.940, 72.8355)}

# code: (res, biz)
WEIGHTS = {
    # Western
    "CCG": (0.20, 1.00), "MEL": (0.20, 0.50), "CYR": (0.20, 0.30), "GTR": (0.30, 0.30), "MMCT": (0.30, 0.40),
    "MX": (0.20, 0.30), "PL": (0.20, 0.55), "PBHD": (0.20, 0.35), "DDR": (0.60, 0.50), "MRU": (0.20, 0.15),
    "MM": (0.30, 0.20), "BA": (0.50, 0.45), "KHAR": (0.30, 0.15), "STC": (0.40, 0.25), "VLP": (0.40, 0.20),
    "ADH": (0.75, 0.40), "JOS": (0.50, 0.10), "RMAR": (0.30, 0.08), "GMN": (0.60, 0.15), "MDD": (0.70, 0.10),
    "KILE": (0.60, 0.08), "BVI": (0.90, 0.10), "DIC": (0.40, 0.05), "MIRA": (0.60, 0.05), "BYR": (0.70, 0.05),
    "NIG": (0.30, 0.03), "BSR": (0.60, 0.05), "NSP": (0.80, 0.03), "VR": (1.00, 0.02), "VTN": (0.15, 0.02),
    "SAH": (0.20, 0.02), "KLV": (0.15, 0.02), "PLG": (0.35, 0.05), "UOI": (0.10, 0.02), "BOR": (0.35, 0.08),
    "VGN": (0.10, 0.02), "DRD": (0.40, 0.02),
    # Central main
    "CSMT": (0.20, 1.00), "MSD": (0.20, 0.35), "SNRD": (0.20, 0.25), "BY": (0.30, 0.30), "CHG": (0.20, 0.20),
    "CRD": (0.20, 0.30), "PR": (0.20, 0.50), "DR": (0.60, 0.50), "MTN": (0.30, 0.20), "SION": (0.30, 0.25),
    "CLA": (0.60, 0.45), "VVH": (0.30, 0.20), "GC": (0.65, 0.40), "VK": (0.40, 0.25), "KJMG": (0.40, 0.20),
    "BND": (0.60, 0.08), "NHU": (0.30, 0.05), "MLND": (0.65, 0.10), "TNA": (1.00, 0.45), "KLVA": (0.50, 0.05),
    "MBQ": (0.70, 0.03), "DIVA": (0.70, 0.05), "KOPR": (0.40, 0.03), "DI": (0.95, 0.05), "THK": (0.40, 0.03),
    "KYN": (1.00, 0.30), "SHAD": (0.40, 0.03), "ABY": (0.40, 0.03), "TLA": (0.60, 0.03), "KDV": (0.30, 0.02),
    "VSD": (0.30, 0.02), "ASO": (0.25, 0.02), "KSRA": (0.35, 0.02), "VLDI": (0.50, 0.03), "ULNR": (0.70, 0.05),
    "ABH": (0.80, 0.05), "BUD": (0.80, 0.03), "VGI": (0.25, 0.02), "SHLU": (0.20, 0.02), "NRL": (0.35, 0.02),
    "KJT": (0.40, 0.03), "KHPI": (0.30, 0.02),
    # Harbour
    "DKRD": (0.20, 0.20), "RRD": (0.20, 0.20), "CTGN": (0.20, 0.25), "SVE": (0.20, 0.30), "VDLR": (0.30, 0.30),
    "KCE": (0.30, 0.25), "GTBN": (0.30, 0.10), "CHF": (0.30, 0.10), "TKNG": (0.40, 0.08), "CMBR": (0.55, 0.15),
    "GV": (0.45, 0.05), "MNKD": (0.45, 0.05), "VSH": (0.55, 0.45), "SNCR": (0.40, 0.15), "JNJ": (0.40, 0.08),
    "NEU": (0.50, 0.20), "SWDK": (0.40, 0.15), "BEPR": (0.45, 0.40), "KHAG": (0.55, 0.10), "MANR": (0.30, 0.05),
    "KNDS": (0.30, 0.05), "PNVL": (0.85, 0.10),
    # Trans-Harbour (Navi Mumbai offices along the Thane-Belapur belt)
    "DIGH": (0.20, 0.20), "AIRL": (0.35, 0.40), "RABE": (0.30, 0.30), "GNSL": (0.40, 0.30), "KPHN": (0.45, 0.20),
    "TUH": (0.25, 0.40),
    # Port line
    "TRGR": (0.20, 0.05), "BMDR": (0.20, 0.10), "KARP": (0.25, 0.15), "GAVN": (0.10, 0.05), "SEMK": (0.10, 0.05),
    "NESA": (0.15, 0.20), "DRGI": (0.15, 0.15), "URAN": (0.30, 0.10),
}

# Where most people reach the platform, for the stations we know: city end, middle or far end.
FOB = {
    "CCG": "city", "GTR": "city", "MMCT": "far", "PL": "far", "DDR": "middle", "MRU": "city", "MM": "far",
    "BA": "city", "STC": "far", "ADH": "middle", "JOS": "city", "GMN": "far", "KILE": "city", "BVI": "middle",
    "DIC": "far", "BYR": "city", "BSR": "far", "VR": "city", "CSMT": "city", "DR": "middle", "CLA": "far",
    "GC": "city", "TNA": "middle", "DI": "city", "KYN": "far", "VSH": "middle", "PNVL": "city",
}

# Platform walking links between separate stations (minutes).
WALK_LINKS = [("DDR", "DR", 6)]

SHORT_NAME = {
    "CSMT": "CSMT", "CCG": "CHURCHGATE", "MMCT": "MUMBAI CTL", "DDR": "DADAR", "DR": "DADAR", "ADH": "ANDHERI",
    "BVI": "BORIVALI", "BYR": "BHAYANDAR", "VR": "VIRAR", "DRD": "DAHANU RD", "GMN": "GOREGAON", "BA": "BANDRA",
    "KYN": "KALYAN", "TNA": "THANE", "DI": "DOMBIVLI", "KSRA": "KASARA", "KJT": "KARJAT", "KHPI": "KHOPOLI",
    "BUD": "BADLAPUR", "ABH": "AMBERNATH", "TLA": "TITWALA", "CLA": "KURLA", "GC": "GHATKOPAR", "PR": "PAREL",
    "PNVL": "PANVEL", "VSH": "VASHI", "BEPR": "BELAPUR", "NEU": "NERUL", "VDLR": "WADALA", "MNKD": "MANKHURD",
    "URAN": "URAN", "ASO": "ASANGAON", "MLND": "MULUND", "BND": "BHANDUP", "VLDI": "VITTHALWADI",
    "NRL": "NERAL", "SION": "SION", "CMBR": "CHEMBUR", "BSR": "VASAI RD", "NSP": "NALLASOPARA",
}

DISPLAY_NAME = {"CSMT": "CSMT", "DDR": "Dadar (WR)", "DR": "Dadar (CR)", "MMCT": "Mumbai Central"}

# Approximate coach layout of a rake, counted from the city end. Varies by rake.
COACH_LAYOUT_12 = [
    "general", "general", "first", "ladies",
    "general", "first", "ladies", "general",
    "general", "general", "first", "ladies",
]
COACH_LAYOUT_15 = [
    "general", "general", "first", "ladies", "general",
    "general", "first", "ladies", "general", "general",
    "general", "general", "first", "ladies", "general",
]


def default_weights(dist_cbd_km: float) -> tuple[float, float]:
    if dist_cbd_km < 6:
        return 0.2, 0.3
    if dist_cbd_km < 15:
        return 0.35, 0.15
    return 0.4, 0.05
