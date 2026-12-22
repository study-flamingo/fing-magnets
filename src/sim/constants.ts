/** Physical and model constants (SI). */
export const MU0 = 4e-7 * Math.PI; // T·m/A
/** μ0 / 4π = 1e-7 exactly (in the pre-2019 SI it was exact; still exact to measurement precision). */
export const C_DIPOLE = MU0 / (4 * Math.PI);

/** Typical remanence of an N42 sintered NdFeB magnet: Br ≈ 1.30 T → M = Br/μ0. Used only for display hints. */
export const N42_MAGNETIZATION = 1.3 / MU0; // ≈ 1.03e6 A/m

/** Straight segments used to discretise one circular current loop for Biot–Savart. */
export const LOOP_SEGMENTS = 48;
