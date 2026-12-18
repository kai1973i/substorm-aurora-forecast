/*
 * Convert AACGM-v2 latitude/MLT to CGM latitude/MLT for the IMAGE FUV WIC
 * boundary comparison.
 *
 * Input lines (stdin):  year month day hour minute second aacgm_lat aacgm_mlt
 * Output lines (stdout): cgm_lat cgm_mlt
 *
 * Method:
 *   1. AACGM MLT -> AACGM longitude with the AACGM-v2 C library.
 *   2. AACGM latitude/longitude at 110 km -> geographic (geodetic) with
 *      AACGM_v2_Convert(..., A2G).
 *   3. Geographic -> geocentric WGS84, then trace the IGRF-14 field line to
 *      the centred dipole equatorial plane. Map the crossing back along a
 *      dipole field line to the same altitude (110 km) to get CGM latitude.
 *      CGM longitude is the dipole longitude of the crossing.
 *   4. CGM MLT from the great-circle meridian through the point and the CGM
 *      pole, using the Sun position from the Astronomical Algorithms code
 *      included with AACGM-v2 (same definition as NASA OMNIWeb CGM).
 *
 * Arguments: dipole_pole_lat dipole_pole_lon cgm_pole_lat cgm_pole_lon
 *   Passed in degrees by scripts/convert-oval-satellite-coords.mjs.
 *
 * Build (inside the extracted AACGM-v2 C library directory):
 *   gcc -O2 -I. -o aacgm_to_cgm aacgm_to_cgm.c aacgmlib_v2.c igrflib.c \
 *       astalglib.c mlt_v2.c rtime.c -lm
 * Env:
 *   AACGM_v2_DAT_PREFIX=/path/to/aacgm_coeffs-14-
 *   IGRF_COEFFS=/path/to/igrf14coeffs.txt
 */
#include <stdio.h>
#include <stdlib.h>
#include <math.h>
#include "aacgmlib_v2.h"
#include "mlt_v2.h"
#include "igrflib.h"
#include "astalg.h"

static double ax, ay, az; /* dipole north pole unit vector */
static double xx, xy, xz; /* dipole x axis (zero dipole longitude) */
static double yx, yy, yz; /* dipole y axis */
static double cpx, cpy, cpz; /* CGM pole unit vector */

static void bcart(const double x[3], double b[3]) {
    double r = sqrt(x[0] * x[0] + x[1] * x[1] + x[2] * x[2]);
    double theta = acos(x[2] / r);
    double phi = atan2(x[1], x[0]);
    double rtp[3] = {r / RE, theta, phi};
    double brtp[3];
    IGRF_compute(rtp, brtp);
    double st = sin(theta), ct = cos(theta), sp = sin(phi), cp = cos(phi);
    b[0] = brtp[0] * st * cp + brtp[1] * ct * cp - brtp[2] * sp;
    b[1] = brtp[0] * st * sp + brtp[1] * ct * sp + brtp[2] * cp;
    b[2] = brtp[0] * ct - brtp[1] * st;
}

static int trace_cross(const double x0[3], int sign, double yc[3]) {
    const double ds = 10.0; /* km */
    const int max_steps = 500000; /* enough for the highest WIC latitudes */
    double y[3] = {x0[0], x0[1], x0[2]};
    double prev = y[0] * ax + y[1] * ay + y[2] * az;
    for (int i = 0; i < max_steps; i++) {
        double b[3];
        bcart(y, b);
        double bn = sqrt(b[0] * b[0] + b[1] * b[1] + b[2] * b[2]);
        double y2[3];
        for (int k = 0; k < 3; k++) y2[k] = y[k] + sign * ds * b[k] / bn;
        double d2 = y2[0] * ax + y2[1] * ay + y2[2] * az;
        if (prev * d2 <= 0.0) {
            double f = prev / (prev - d2);
            for (int k = 0; k < 3; k++) yc[k] = y[k] + (y2[k] - y[k]) * f;
            double r = sqrt(yc[0] * yc[0] + yc[1] * yc[1] + yc[2] * yc[2]);
            if (r > RE) return 1;
            return 0;
        }
        for (int k = 0; k < 3; k++) y[k] = y2[k];
        prev = d2;
    }
    return 0;
}

static void geod2geoc_xyz(double lat, double lon, double alt, double x[3]) {
    double rtp[3];
    geod2geoc(lat, lon, alt, rtp);
    double r = rtp[0] * RE;
    double theta = rtp[1], phi = rtp[2];
    x[0] = r * sin(theta) * cos(phi);
    x[1] = r * sin(theta) * sin(phi);
    x[2] = r * cos(theta);
}

static void sun_vec(int yr, int mo, int dy, int hr, int mt, int sc, double s[3]) {
    double dd = AstAlg_dday(dy, hr, mt, sc);
    double jd = AstAlg_jde(yr, mo, dd);
    double eqt = AstAlg_equation_of_time(jd);
    double dec = AstAlg_solar_declination(jd);
    double ut = hr * 3600. + mt * 60. + sc;
    double at = ut + eqt * 60.;
    double slon = (43200. - at) * 15. / 3600.;
    double t = (90.0 - dec) * M_PI / 180.0, p = slon * M_PI / 180.0;
    s[0] = sin(t) * cos(p);
    s[1] = sin(t) * sin(p);
    s[2] = cos(t);
}

int main(int argc, char **argv) {
    if (argc < 5) {
        fprintf(stderr, "usage: %s dipole_pole_lat dipole_pole_lon cgm_pole_lat cgm_pole_lon\n", argv[0]);
        return 1;
    }
    double plat = atof(argv[1]) * M_PI / 180.0;
    double plon = atof(argv[2]) * M_PI / 180.0;
    ax = cos(plat) * cos(plon);
    ay = cos(plat) * sin(plon);
    az = sin(plat);

    /* Dipole x axis: projection of the geographic north pole onto the dipole
     * equator, negated. This matches the CGM longitude convention of NASA
     * OMNIWeb (zero at the dipole meridian opposite the geographic pole). */
    double gz[3] = {0, 0, 1};
    double dot = gz[0] * ax + gz[1] * ay + gz[2] * az;
    double px = gz[0] - dot * ax, py = gz[1] - dot * ay, pz = gz[2] - dot * az;
    double pn = sqrt(px * px + py * py + pz * pz);
    xx = -px / pn;
    xy = -py / pn;
    xz = -pz / pn;
    yx = ay * xz - az * xy;
    yy = az * xx - ax * xz;
    yz = ax * xy - ay * xx;

    double cplat = atof(argv[3]);
    double cplon = atof(argv[4]);
    double cpt = (90.0 - cplat) * M_PI / 180.0;
    double cpp = cplon * M_PI / 180.0;
    cpx = sin(cpt) * cos(cpp);
    cpy = sin(cpt) * sin(cpp);
    cpz = cos(cpt);

    IGRF_loadcoeffs();
    int yr, mo, dy, hr, mt, sc;
    double mlat, mlt;
    while (scanf("%d %d %d %d %d %d %lf %lf", &yr, &mo, &dy, &hr, &mt, &sc, &mlat, &mlt) == 8) {
        IGRF_SetDateTime(yr, mo, dy, hr, mt, sc);
        AACGM_v2_SetDateTime(yr, mo, dy, hr, mt, sc);
        double mlon = inv_MLTConvertYMDHMS_v2(yr, mo, dy, hr, mt, sc, mlt);
        double glat, glon, h;
        int err = AACGM_v2_Convert(mlat, mlon, 110.0, &glat, &glon, &h, A2G);
        if (err != 0) {
            printf("NaN NaN\n");
            continue;
        }
        double x[3];
        geod2geoc_xyz(glat, glon, h, x);
        double yc[3];
        int ok = trace_cross(x, 1, yc) || trace_cross(x, -1, yc);
        if (!ok) {
            printf("NaN NaN\n");
            continue;
        }
        double req = sqrt(yc[0] * yc[0] + yc[1] * yc[1] + yc[2] * yc[2]);
        double r0 = sqrt(x[0] * x[0] + x[1] * x[1] + x[2] * x[2]);
        double clat = acos(sqrt(r0 / req)) * 180.0 / M_PI;
        if (glat < 0) clat = -clat;

        /* CGM MLT: signed angle around the CGM pole between the subsolar
         * meridian and the local CGM meridian (great circle through the point
         * and the CGM pole). */
        double p[3] = {x[0] / r0, x[1] / r0, x[2] / r0};
        double s[3];
        sun_vec(yr, mo, dy, hr, mt, sc, s);
        double pc = p[0] * cpx + p[1] * cpy + p[2] * cpz;
        double sc_ = s[0] * cpx + s[1] * cpy + s[2] * cpz;
        double pp[3] = {p[0] - pc * cpx, p[1] - pc * cpy, p[2] - pc * cpz};
        double sp[3] = {s[0] - sc_ * cpx, s[1] - sc_ * cpy, s[2] - sc_ * cpz};
        double ppn = sqrt(pp[0] * pp[0] + pp[1] * pp[1] + pp[2] * pp[2]);
        double spn = sqrt(sp[0] * sp[0] + sp[1] * sp[1] + sp[2] * sp[2]);
        for (int k = 0; k < 3; k++) {
            pp[k] /= ppn;
            sp[k] /= spn;
        }
        double cross[3] = {
            sp[1] * pp[2] - sp[2] * pp[1],
            sp[2] * pp[0] - sp[0] * pp[2],
            sp[0] * pp[1] - sp[1] * pp[0],
        };
        double ang = atan2(
            cross[0] * cpx + cross[1] * cpy + cross[2] * cpz,
            sp[0] * pp[0] + sp[1] * pp[1] + sp[2] * pp[2]
        ) * 180.0 / M_PI;
        double cmlt = fmod(12.0 + ang / 15.0, 24.0);
        if (cmlt < 0) cmlt += 24.0;
        printf("%.4f %.4f\n", clat, cmlt);
    }
    return 0;
}
