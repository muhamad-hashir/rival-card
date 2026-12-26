"""Draws the avatars in assets/avatars as vector shapes and saves them as 256 x 256 PNG. No outside artwork is used.

Run from the project folder:  python3 scripts/make-avatar-art.py [output folder] [avatar names...]
Needs Python 3 with Pillow, and Google Chrome to turn the shapes into pixels. This is a drawing tool, not part of the app.

panda.png and bot.png are older drawings and are not made here. They set the style of all others: a thick navy line,
flat colours with one shadow, a big head and a clear mood. Paid avatars have real metal, jewels and glowing light.
"""
import itertools
import math
import os
import subprocess
import sys
import tempfile

from PIL import Image

INK = "#10123F"
WHITE = "#FFFFFF"
RED, RED_D = "#E5383B", "#A81E33"
GOLD, GOLD_L, GOLD_D = "#FFC629", "#FFE98A", "#E08A00"
SIZE, ZOOM = 256, 4
ids = itertools.count()
DEFS = []  # gradients, filters and masks of the picture being drawn


def path(d, fill="none", extra=""):
    return f'<path d="{d}" fill="{fill}" {extra}/>'


def line(d, color=INK, width=6, extra=""):
    return path(d, "none", f'stroke="{color}" stroke-width="{width}" stroke-linecap="round" stroke-linejoin="round" {extra}')


def dot(x, y, r, fill, extra=""):
    return f'<circle cx="{x}" cy="{y}" r="{r}" fill="{fill}" {extra}/>'


def oval(x, y, rx, ry, fill, extra=""):
    return f'<ellipse cx="{x}" cy="{y}" rx="{rx}" ry="{ry}" fill="{fill}" {extra}/>'


def shape(d, fill, inside="", width=6):
    """A filled shape with the navy line. `inside` is cut off at its edge: shadows, shine and patterns."""
    name = f"c{next(ids)}"
    return (
        f'<clipPath id="{name}"><path d="{d}"/></clipPath>{path(d, fill)}'
        f'<g clip-path="url(#{name})">{inside}</g>{line(d, INK, width)}'
    )


def ball(x, y, r, fill, inside="", width=6):
    return shape(f"M{x - r} {y}a{r} {r} 0 1 0 {2 * r} 0a{r} {r} 0 1 0 {-2 * r} 0Z", fill, inside, width)


def mirror(content):
    return f'<g transform="matrix(-1 0 0 1 256 0)">{content}</g>'


def both(content):
    return content + mirror(content)


def turn(content, degrees, x=128, y=128):
    return f'<g transform="rotate({degrees} {x} {y})">{content}</g>'


def gradient(stops, x1=0, y1=0, x2=0, y2=1):
    name = f"g{next(ids)}"
    colors = "".join(f'<stop offset="{at}" stop-color="{color}"/>' for at, color in stops)
    return f'<linearGradient id="{name}" x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}">{colors}</linearGradient>', f"url(#{name})"


def glow(inner, outer, y=0.42, r=0.62):
    name = f"g{next(ids)}"
    return (
        f'<radialGradient id="{name}" cx="0.5" cy="{y}" r="{r}"><stop offset="0" stop-color="{inner}"/>'
        f'<stop offset="1" stop-color="{outer}"/></radialGradient>',
        f"url(#{name})",
    )


def sparkle(x, y, r, color):
    q = r * 0.22
    return path(f"M{x} {y - r}L{x + q} {y - q}L{x + r} {y}L{x + q} {y + q}L{x} {y + r}L{x - q} {y + q}L{x - r} {y}L{x - q} {y - q}Z", color)


def star(x, y, r, color, inner=0.45):
    points = [
        (x + math.sin(i * math.pi / 5) * (r if i % 2 == 0 else r * inner), y - math.cos(i * math.pi / 5) * (r if i % 2 == 0 else r * inner))
        for i in range(10)
    ]
    return path("M" + "L".join(f"{a:.1f} {b:.1f}" for a, b in points) + "Z", color)


def wrap(content):
    content = "".join(DEFS) + content
    DEFS.clear()
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="{SIZE * ZOOM}" height="{SIZE * ZOOM}" viewBox="0 0 256 256">{content}</svg>'


def round_clip(content, r):
    name = f"c{next(ids)}"
    return f'<clipPath id="{name}"><circle cx="128" cy="128" r="{r}"/></clipPath><g clip-path="url(#{name})">{content}</g>'


GLOSS = line("M34 72A110 110 0 0 1 222 72", WHITE, 4.5, 'opacity=".16"')


def standard(content, inner, outer, ring, dots=(), behind=""):
    """The round frame of the panda, in another colour."""
    defs, fill = glow(inner, outer)
    dots = "".join(dot(x, y, r, color) for x, y, r, color in dots)
    return wrap(
        defs
        + dot(128, 128, 125, INK)
        + dot(128, 128, 119, fill)
        + round_clip(behind, 119)
        + dot(128, 128, 111, "none", f'stroke="{ring}" stroke-width="1.6" opacity=".3"')
        + dots
        + round_clip(content, 120)
        + dot(128, 128, 118, "none", f'stroke="{ring}" stroke-width="1.8" opacity=".75"')
        + GLOSS
    )


# ---------------------------------------------------------------- avatars for coins

def bunny():
    fur, fur_d, pink = "#FFFDFB", "#E3D3EC", "#FFA9C6"
    left_ear = shape(
        "M84 112C62 88 54 46 70 26C80 16 94 26 102 48C109 66 112 86 112 104Z", fur,
        path("M88 108C74 84 68 52 76 38C86 36 98 70 101 104Z", pink) + path("M54 20C50 60 64 96 84 116L70 116L46 60Z", fur_d),
    )
    right_ear = shape(
        "M144 104C142 78 148 48 164 36C180 26 196 34 206 52L172 112Z", fur,
        path("M156 106C154 82 160 58 170 50L186 62L172 108Z", pink),
    ) + shape("M164 38C186 24 214 38 226 74C230 88 218 96 206 86C196 76 186 66 172 62C160 58 156 44 164 38Z", fur, path("M172 62C190 62 206 78 214 92L232 90L226 74C214 70 196 56 176 52Z", fur_d))
    head = shape(
        "M58 150C58 112 90 92 128 92C166 92 198 112 198 150C198 188 166 206 128 206C90 206 58 188 58 150Z", fur,
        path("M50 160C66 196 100 200 128 199C158 200 190 196 206 160V212H50Z", fur_d),
    )
    eye = (
        oval(98, 148, 13.5, 17.5, INK) + oval(98, 155, 9, 8.5, "#8B46D6") + dot(93, 141, 5.4, WHITE) + dot(103, 154, 2.6, WHITE)
        + line("M86 137L77 131", INK, 4.5) + line("M84 145L74 143", INK, 4.5)
    )
    face = both(eye + line("M88 119C94 114 101 114 106 117", INK, 4.5) + oval(76, 170, 10.5, 6, "#FF9DB5"))
    mouth = (
        shape("M122 178H134V187C134 191 122 191 122 187Z", WHITE, line("M128 178V192", INK, 2.5), 3.5)
        + line("M110 172C112 181 125 181 128 174C131 181 144 181 146 172", INK, 5)
        + path("M119 162C121 158 126 159 128 162C130 159 135 158 137 162C139 167 132 171 128 173C124 171 117 167 119 162Z", "#F2568A", f'stroke="{INK}" stroke-width="4" stroke-linejoin="round"')
    )
    bow = turn(
        shape("M150 98C136 82 122 82 120 92C116 104 122 118 130 118C138 118 146 108 150 98Z", RED, path("M150 98L118 108V124H140Z", RED_D), 5.5)
        + shape("M150 98C164 82 178 82 180 92C184 104 178 118 170 118C162 118 154 108 150 98Z", RED, path("M150 98L182 108V124H160Z", RED_D), 5.5)
        + shape("M141 99C141 90 159 90 159 99C159 110 141 110 141 99Z", "#FF6B6E", "", 5) , 12, 150, 98)
    body = shape("M70 262C72 214 100 196 128 196C156 196 184 214 186 262Z", "#5AA9F5", path("M60 196H196V214C160 222 96 222 60 214Z", "#2F7FE0")) + line("M84 214C104 228 152 228 172 214", GOLD, 7)
    return standard(left_ear + right_ear + body + head + face + mouth + f'<g transform="translate(16 -2)">{bow}</g>', "#A8488F", "#4A1650", "#FF8CC6",
                    [(36, 128, 3, "#FFD2E4"), (222, 128, 3.2, GOLD), (40, 176, 2.4, "#FF8CC6")])


def shield():
    steel, steel_d, steel_l = "#B9CBE6", "#7F97C4", "#EAF2FF"
    plume = shape("M126 62C118 34 138 14 170 20C202 26 214 52 206 84C196 70 184 64 172 66C158 68 144 70 134 74Z", RED,
                  path("M130 74C150 56 178 48 208 66V92H130Z", RED_D) + line("M140 50C152 36 170 34 184 42", "#FF8A84", 5))
    body = shape("M56 262C58 212 92 196 128 196C164 196 198 212 200 262Z", "#2F7FE0", path("M52 236C70 206 100 204 128 204V190H48Z", "#5AA9F5"))
    helmet = shape(
        "M66 134C66 84 92 58 128 58C164 58 190 84 190 134C190 154 188 168 182 180C168 194 150 200 128 200C106 200 88 194 74 180C68 168 66 154 66 134Z", steel,
        path("M152 50C176 80 178 160 150 204H200V50Z", steel_d) + line("M82 104C86 86 96 76 108 72", steel_l, 8),
    )
    slot = shape("M80 118C96 112 160 112 176 118C179 132 177 142 172 150C160 154 144 154 138 158C136 168 134 176 128 182C122 176 120 168 118 158C112 154 96 154 84 150C79 142 77 132 80 118Z", "#171A4F", "", 5)
    eyes = both(path("M90 126L116 134C115 145 104 149 97 145C92 141 90 134 90 126Z", "#FFF3C4") + dot(107, 137, 4.6, INK))
    ridge = shape("M120 56H136L135 110C133 114 123 114 121 110Z", GOLD, path("M129 50H140V120H129Z", GOLD_D), 5)
    holes = both("".join(dot(x, y, 2.8, INK) for x, y in ((92, 168), (101, 174), (92, 178))))
    crest = shape("M78 190C96 190 112 186 128 178C144 186 160 190 178 190C180 222 162 244 128 258C94 244 76 222 78 190Z", GOLD, path("M128 170H190V262H128Z", GOLD_D))
    crest += shape("M90 200C104 199 117 196 128 191C139 196 152 199 166 200C166 220 152 236 128 246C104 236 90 220 90 200Z", "#38C6F4", path("M128 180H180V250H128Z", "#1477C4"), 4)
    return standard(plume + body + helmet + slot + eyes + ridge + holes + crest + star(128, 216, 15, WHITE), "#1C93A6", "#08324A", "#5CE1F2",
                    [(40, 108, 3, "#5CE1F2"), (46, 74, 2.4, WHITE), (222, 140, 3, GOLD)])


def tiger():
    fur, fur_d = "#FF9F1C", "#E2700A"
    ears = both(ball(74, 74, 25, fur, path("M46 74H100V104H46Z", fur_d)) + dot(75, 76, 12, "#FFE3C2"))
    head = shape(
        "M56 128C54 84 88 58 128 58C168 58 202 84 200 128L212 150L197 153L202 172L184 173C170 194 150 203 128 203C106 203 86 194 72 173L54 172L59 153L44 150Z", fur,
        path("M40 150C64 196 100 200 128 198C156 200 192 196 216 150V210H40Z", fur_d)
        + path("M120 50H136L132 92C130 96 126 96 124 92Z", INK)
        + both(path("M94 58L107 54L112 82C110 86 107 85 105 82Z", INK) + path("M40 140L68 148L40 158Z", INK) + path("M48 164L76 164L60 178Z", INK)),
    )
    muzzle = shape("M128 150C140 142 170 148 168 170C166 190 146 198 128 198C110 198 90 190 88 170C86 148 116 142 128 150Z", "#FFF9F0", path("M80 178C100 192 156 192 176 178V204H80Z", "#F3D3B0"), 0.01)
    glasses = shape("M62 108H194C196 112 195 118 193 122C190 146 146 150 136 124C133 119 123 119 120 124C110 150 66 146 63 122C61 118 60 112 62 108Z", "#23266E",
                    path("M76 104H92L78 146H62Z", "#5AA9F5") + path("M98 104H104L90 146H84Z", "#5AA9F5") + path("M150 104H166L152 146H136Z", "#5AA9F5") + path("M172 104H178L164 146H158Z", "#5AA9F5"), 5.5)
    mouth = line("M128 168V174C124 184 108 184 103 176M128 174C134 186 154 184 160 170", INK, 5) + path("M143 180L152 178L149 190Z", WHITE, f'stroke="{INK}" stroke-width="3.5" stroke-linejoin="round"')
    nose = path("M116 154C120 150 136 150 140 154C140 162 133 168 128 168C123 168 116 162 116 154Z", "#F2568A", f'stroke="{INK}" stroke-width="4.5"') + oval(124, 156, 4, 2, "#FFB3CC")
    dots = both(dot(98, 168, 2, INK) + dot(105, 175, 2, INK))
    body = shape("M66 262C70 214 98 198 128 198C158 198 186 214 190 262Z", "#2A2F7A", "") + line("M82 200L128 232L174 200", INK, 20) + line("M82 200L128 232L174 200", GOLD, 9)
    return standard(ears + body + head + muzzle + glasses + dots + mouth + nose, "#A85A12", "#451B0C", GOLD,
                    [(36, 118, 3, GOLD), (222, 116, 2.6, "#FFE3C2"), (212, 196, 3, RED)])


def wolf():
    fur, fur_d, light = "#8FA8D6", "#5B74AE", "#F6FAFF"
    ears = both(shape("M66 112C58 84 58 54 64 30C84 42 102 60 114 82Z", fur, path("M74 100C70 78 72 62 75 52C86 62 96 74 102 86Z", "#F29BB0") + path("M56 24L64 112H50Z", fur_d)))
    head = shape(
        "M66 98C88 72 168 72 190 98L216 144L197 144L203 170L182 168C168 192 148 206 128 206C108 206 88 192 74 168L53 170L59 144L40 144Z", fur,
        both(path("M36 146L66 122L78 170L100 204H36Z", fur_d)) + path("M118 66H138L132 104H124Z", fur_d),
    )
    mask = path("M128 116C136 124 138 134 150 138C164 142 176 138 186 142C182 172 154 200 128 200C102 200 74 172 70 142C80 138 92 142 106 138C118 134 120 124 128 116Z", light) + path("M82 168C98 188 158 188 174 168C160 190 142 201 128 201C114 201 96 190 82 168Z", "#CBD9F2")
    left = shape("M80 122C92 118 106 124 114 136C108 146 88 146 80 122Z", "#FFD02E", dot(102, 133, 5.5, INK) + dot(100, 131, 1.8, WHITE), 4.5)
    right = shape("M176 118C164 114 150 122 142 135C148 147 170 146 176 118Z", "#FFD02E", dot(154, 132, 5.5, INK) + dot(152, 130, 1.8, WHITE), 4.5)
    brows = line("M78 113C90 110 104 116 114 126", INK, 7) + line("M180 100C168 98 154 104 146 116", INK, 7)
    nose = path("M112 154C116 147 140 147 144 154C146 163 134 171 128 171C122 171 110 163 112 154Z", INK) + oval(122, 154, 5, 2.4, "#8FA8D6")
    mouth = line("M128 170V177C122 185 108 184 103 178M128 177C138 188 154 182 160 168", INK, 5) + path("M145 181L153 177L152 189Z", WHITE, f'stroke="{INK}" stroke-width="3.5" stroke-linejoin="round"')
    body = shape("M64 262C68 214 98 200 128 200C158 200 188 214 192 262Z", fur_d, "")
    scarf = shape("M78 196C104 214 152 214 178 196L188 214C160 238 96 238 68 214Z", RED, path("M66 214C96 226 160 226 190 214V242H66Z", RED_D)) + shape("M152 224L178 216C186 230 190 244 188 262H158C160 248 158 236 152 224Z", RED, path("M172 210C178 230 178 246 176 262H196V210Z", RED_D))
    moon = dot(176, 70, 46, "#C9D6FF", 'opacity=".22"') + dot(176, 70, 36, "#EEF3FF", 'opacity=".5"')
    return standard(ears + body + scarf + head + mask + left + right + brows + nose + mouth, "#3D4AA8", "#14163F", "#A9B8FF",
                    [(40, 92, 2.6, WHITE), (54, 62, 2, WHITE), (224, 128, 2.6, GOLD), (34, 176, 2, "#A9B8FF")], moon)


def rival():
    skin, skin_d = "#FFD0A1", "#F0A66E"
    body = shape("M58 262C62 214 94 194 128 194C162 194 194 214 198 262Z", "#7C3AED", path("M128 190H204V262H128Z", "#5A1FC0")) + shape("M86 200L128 222L170 200L160 190H96Z", INK, "", 4)
    bolt = path("M136 218L112 244H126L120 262L146 234H131Z", GOLD, f'stroke="{INK}" stroke-width="5" stroke-linejoin="round"')
    ears = both(ball(74, 134, 13, skin, dot(76, 138, 7, skin_d)))
    face = shape("M76 112C74 168 98 200 128 200C158 200 182 168 180 112C170 84 86 84 76 112Z", skin, path("M70 156C90 190 166 190 186 156V206H70Z", skin_d))
    mask = shape("M72 116C92 108 114 112 128 120C142 112 164 108 184 116C190 134 178 152 160 152C146 152 136 144 128 138C120 144 110 152 96 152C78 152 66 134 72 116Z", "#7C3AED", path("M66 138C90 150 166 150 190 138V160H66Z", "#5A1FC0"), 5)
    eyes = shape("M86 126C96 122 108 126 116 134C110 144 90 144 86 126Z", WHITE, dot(104, 134, 5.6, INK) + dot(102, 132, 1.8, WHITE), 4) + shape("M170 126C160 122 148 126 140 134C146 144 166 144 170 126Z", WHITE, dot(155, 134, 5.6, INK) + dot(153, 132, 1.8, WHITE), 4)
    mouth = shape("M108 172C122 178 142 176 154 164C154 182 140 190 128 188C118 187 110 181 108 172Z", WHITE, path("M104 184H160V194H104Z", "#D9DEF2"), 4.5) + line("M152 160L159 164", INK, 4.5)
    hair = shape(
        "M70 124L48 100L70 98L46 62L82 72L82 32L114 58L138 14L148 56L186 30L178 70L212 60L190 96L210 102L186 124L172 100L160 114L146 92L130 112L114 94L100 114L86 100Z", GOLD,
        path("M70 124L48 100L82 98L98 112L112 84L128 104L146 82L160 108L172 88L186 104L212 96V132H70Z", GOLD_D) + path("M138 14L148 56L134 72ZM186 30L178 70L162 72ZM114 58L104 74L82 32Z", GOLD_D) + line("M94 58L108 72M140 40L138 62", GOLD_L, 6),
    )
    return standard(body + bolt + ears + face + mask + eyes + mouth + hair, "#5B3FD6", "#1D1160", "#B79CFF",
                    [(34, 140, 3, GOLD), (224, 134, 3, "#5CE1F2"), (42, 178, 2.4, "#B79CFF")])


def ninja():
    cloth, cloth_d, cloth_l = "#3B4BA8", "#283279", "#6275D8"
    swords = both(turn(shape("M40 58H54V112H40Z", RED, "".join(path(f"M36 {y}L58 {y + 10}V{y + 16}L36 {y + 6}Z", RED_D) for y in range(56, 112, 16)), 5) + shape("M32 108H62V118H32Z", GOLD, "", 5) + shape("M41 118H53V160H41Z", "#C9D6EF", "", 5), -30, 47, 110))
    tails = shape("M176 92C200 78 214 84 232 72C230 92 216 102 198 104Z", RED_D, "") + shape("M176 100C200 100 212 112 230 112C218 128 196 126 176 114Z", RED, "")
    head = shape("M58 126C58 82 90 54 128 54C166 54 198 82 198 126C198 172 166 202 128 202C90 202 58 172 58 126Z", cloth,
                 path("M50 150C76 188 180 188 206 150V210H50Z", cloth_d) + line("M80 84C90 72 102 66 116 64", cloth_l, 8))
    opening = shape("M70 122C92 110 164 110 186 122C192 142 184 156 176 160C152 168 104 168 80 160C72 156 64 142 70 122Z", "#FFD0A1", path("M60 104H196V126C164 118 92 118 60 126Z", "#E89B63"), 5.5)
    eyes = both(shape("M82 132L116 140C114 154 104 157 96 155C87 152 82 143 82 132Z", WHITE, dot(105, 146, 6.4, INK) + dot(102.5, 143.5, 2.1, WHITE), 4) + line("M79 129L116 138", INK, 8))
    band = shape("M60 92C96 78 160 78 196 92L198 116C160 102 96 102 58 116Z", RED, path("M56 108C96 94 160 94 200 108V122H56Z", RED_D))
    plate = shape("M100 80C118 76 138 76 156 80L157 108C138 104 118 104 99 108Z", "#DCE6F7", path("M96 98C120 92 140 92 160 98V112H96Z", "#9DB0D3"), 5) + path("M128 84L134 92L128 100L122 92Z", INK) + dot(107, 87, 2, INK) + dot(149, 87, 2, INK)
    body = shape("M60 262C64 214 96 198 128 198C160 198 192 214 196 262Z", cloth_d, path("M98 262L128 214L158 262Z", INK))
    scarf = shape("M80 194C104 208 152 208 176 194L186 212C158 234 98 234 70 212Z", RED, path("M68 212C98 224 158 224 188 212V238H68Z", RED_D))
    return standard(swords + tails + body + scarf + head + opening + eyes + band + plate, "#A02743", "#3A0B22", "#FF7A8A",
                    [(34, 140, 2.8, GOLD), (222, 150, 2.8, "#FFB0BA"), (36, 182, 2.2, "#FF7A8A")])


def jester():
    blue, blue_d = "#2F7FE0", "#1D4FA8"
    bell = lambda x, y, r=11: ball(x, y, r, GOLD, path(f"M{x - 20} {y + 2}H{x + 20}V{y + 20}H{x - 20}Z", GOLD_D), 5) + line(f"M{x - r * .5} {y + 3}H{x + r * .5}", INK, 3)
    left = shape("M70 118C66 94 52 88 40 108C22 76 44 42 82 44C108 46 126 66 130 104Z", RED, path("M40 110C44 70 76 60 128 92V120H60Z", RED_D) + line("M52 68C62 56 74 54 86 56", "#FF8A84", 6))
    right = shape("M186 118C190 94 204 88 216 108C234 76 212 42 174 44C148 46 130 66 126 104Z", blue, path("M216 110C212 70 180 60 128 92V120H196Z", blue_d) + line("M176 55C188 55 198 60 204 70", "#8CC4FF", 6))
    middle = shape("M94 108C96 70 108 46 128 28C148 46 160 70 162 108Z", GOLD, path("M128 20H170V120H128Z", GOLD_D))
    face = shape("M72 114C68 174 96 209 128 209C160 209 188 174 184 114C160 100 96 100 72 114Z", "#FFF8EF", path("M64 164C88 204 168 204 192 164V216H64Z", "#E4D3E6"))
    band = shape("M66 104C100 92 156 92 190 104L186 124L170 114L156 128L142 113L128 128L114 113L100 128L86 114L70 124Z", "#8B46D6", path("M60 112L196 112V130H60Z", "#6A2BB0"), 5.5)
    patch = path("M98 118L112 143L98 168L84 143Z", RED) + path("M158 118L172 143L158 168L144 143Z", blue)
    eyes = shape("M85 144C88 132 108 132 111 144C108 152 88 152 85 144Z", WHITE, dot(101, 143, 5.4, INK) + dot(99, 141, 1.8, WHITE), 4.5) + line("M146 146C150 137 166 137 170 146", INK, 6)
    mouth = shape("M94 162C112 171 144 171 162 162C160 181 146 189 128 189C110 189 96 181 94 162Z", "#7A1230", path("M88 156H168V173C146 178 110 178 88 173Z", WHITE) + oval(128, 189, 14, 7, "#F2568A") + "".join(line(f"M{x} 160V175", "#C9CEE6", 2) for x in (106, 117, 128, 139, 150)), 5) + line("M89 159L97 165M167 159L159 165", INK, 5)
    nose = ball(128, 153, 7.5, RED, dot(126, 150, 2.4, "#FFB3B3"), 4.5)
    body = shape("M64 262C68 226 96 206 128 206C160 206 188 226 192 262Z", "#5A1FA6", "")
    ruff = shape("M62 206L82 194L128 206L174 194L194 206L184 232L162 220L150 240L128 222L106 240L94 220L72 232Z", GOLD, path("M106 190L94 220L106 242L128 222V200Z", WHITE) + path("M150 190L162 220L184 234L200 206L174 190Z", WHITE) + path("M60 200L72 232L82 226L78 192Z", GOLD_D), 5.5)
    return standard(left + right + middle + body + ruff + face + patch + band + eyes + mouth + nose + bell(40, 114) + bell(216, 114) + bell(128, 30, 10), "#17876A", "#06343A", "#5EE6B8",
                    [(38, 156, 3, RED), (222, 160, 3, GOLD), (72, 34, 2.4, WHITE)])


def flame():
    outer = "M132 14C134 50 178 60 192 102C199 95 202 84 199 70C226 100 230 148 212 184C198 214 166 234 128 234C90 234 58 214 44 184C28 148 34 110 62 82C61 96 66 106 74 110C78 72 124 58 132 14Z"
    middle = "M130 58C134 88 164 98 176 128C182 124 184 118 184 112C200 138 202 164 190 188C178 212 154 224 128 224C102 224 78 212 66 188C54 162 58 138 74 118C74 126 78 132 84 134C88 106 122 96 130 58Z"
    core = "M128 104C134 124 156 130 166 154C176 178 160 220 128 220C96 220 80 178 90 154C98 134 122 126 128 104Z"
    fire = shape(outer, "#F0402F", path("M132 14C140 60 212 90 206 190L240 190V60Z", "#C21F35") + path(middle, "#FF8A1E") + path(core, "#FFD02E"))
    left = oval(100, 160, 16, 20, INK) + oval(100, 162, 12.5, 16, WHITE) + oval(104, 165, 7.5, 10.5, INK) + dot(101, 159, 3.4, WHITE)
    right = oval(156, 160, 16, 20, INK) + oval(156, 162, 12.5, 16, WHITE) + oval(152, 165, 7.5, 10.5, INK) + dot(149, 159, 3.4, WHITE)
    lids = line("M80 138L114 149", INK, 8) + line("M176 138L142 149", INK, 8)
    mouth = shape("M100 189C116 197 140 197 156 189C154 211 142 218 128 218C114 218 102 211 100 189Z", "#7A1230", oval(128, 218, 14, 8, "#FF7A6B") + path("M106 186L118 192L112 203Z", WHITE) + path("M150 186L138 192L144 203Z", WHITE), 5)
    sparks = sparkle(62, 56, 9, GOLD) + sparkle(204, 42, 8, "#FF8A1E")
    return standard(fire + left + right + lids + mouth + sparks, "#3F46C4", "#12124A", "#FF9A4D",
                    [(36, 92, 3, GOLD), (226, 86, 2.6, "#FF8A1E"), (30, 160, 2.4, "#FF8A1E")])


def champ():
    fur, fur_d, white = "#E0A468", "#B97438", "#FFF9F0"
    ears = both(shape("M78 98C62 78 44 84 40 104C38 122 48 134 66 130Z", fur_d, path("M66 96L44 108L56 130H74Z", "#8E5226")))
    head = shape("M58 134C56 98 88 82 128 82C168 82 200 98 198 134C206 148 204 170 194 182C180 200 152 206 128 206C104 206 76 200 62 182C52 170 50 148 58 134Z", fur,
                 path("M112 76H144C140 106 142 124 152 144H104C114 124 116 106 112 76Z", white) + path("M44 164C64 200 100 206 128 206C156 206 192 200 212 164V214H44Z", fur_d))
    eyes = both(oval(92, 134, 15, 14, WHITE, f'stroke="{INK}" stroke-width="4.5"') + dot(97, 135, 7, INK) + dot(94.5, 132, 2.4, WHITE) + path("M74 128C78 112 104 112 110 130C100 122 86 122 74 128Z", fur, f'stroke="{INK}" stroke-width="4.5" stroke-linejoin="round"'))
    jaw = shape("M84 178C92 204 164 204 172 178Z", white, path("M80 190H176V208H80Z", "#E6CDB4"), 5.5)
    jowls = shape("M128 156C138 146 176 150 180 172C182 190 150 192 128 176C106 192 74 190 76 172C80 150 118 146 128 156Z", white, path("M70 176C90 188 112 184 128 170C144 184 166 188 186 176V196H70Z", "#E6CDB4"), 5.5)
    teeth = both(path("M100 190L113 189L106 173Z", WHITE, f'stroke="{INK}" stroke-width="4" stroke-linejoin="round"'))
    nose = path("M108 148C112 140 144 140 148 148C150 158 136 166 128 166C120 166 106 158 108 148Z", INK) + oval(120, 148, 6, 2.6, "#7C83C9")
    dots = both("".join(dot(x, y, 2, INK) for x, y in ((90, 168), (98, 173), (99, 164))))
    crown = turn(
        shape("M82 88L74 38L104 60L128 24L152 60L182 38L174 88C150 96 106 96 82 88Z", GOLD, path("M128 10H190V100H128Z", GOLD_D) + path("M76 74C110 84 146 84 180 74V100H76Z", "#FFDB5C") + path("M128 80C146 80 164 78 180 74V100H128Z", "#F5A800"))
        + dot(74, 38, 6, RED, f'stroke="{INK}" stroke-width="4.5"') + dot(182, 38, 6, RED, f'stroke="{INK}" stroke-width="4.5"') + dot(128, 24, 7, RED, f'stroke="{INK}" stroke-width="4.5"')
        + line("M90 62L93 72", GOLD_L, 5), -6, 128, 88)
    body = shape("M56 262C60 220 92 200 128 200C164 200 196 220 200 262Z", RED, path("M128 200H204V262H128Z", RED_D))
    ribbon = shape("M92 200L120 240H136L164 200L148 196L128 224L108 196Z", "#2F7FE0", path("M128 190H170V244H128Z", "#1D5BB0"), 5)
    medal = ball(128, 240, 14, GOLD, "", 5) + star(128, 240, 9, WHITE)
    return standard(ears + body + ribbon + head + eyes + jaw + jowls + teeth + dots + nose + crown + medal, "#2C62C9", "#0E1F5C", GOLD,
                    [(36, 150, 3, GOLD), (222, 152, 3, RED), (42, 74, 2.4, WHITE), (214, 66, 2.4, WHITE)])


def dragon():
    red, red_d, red_l = "#EB3B3B", "#A81E3A", "#FF7B6B"
    fins = both(shape("M80 112L40 82L46 110L26 120L44 136L34 158L64 156L84 166Z", "#FF9A2E", path("M26 120L80 134L34 160L70 180L90 150Z", "#D9620F") + line("M46 96L80 128M42 122L78 136M46 150L78 146", INK, 3)))
    horns = both(shape("M82 118C62 94 54 58 64 22C76 46 98 62 120 90Z", "#FFE9B8", path("M64 20C64 60 78 92 98 116L76 116L46 60Z", "#E8B25A") + line("M62 58L80 50M70 80L94 68", "#C98A2E", 3.5)))
    body = shape("M64 262C68 218 98 200 128 200C158 200 188 218 192 262Z", red_d, path("M100 200H156V262H100Z", "#FFD9A0") + "".join(line(f"M98 {y}C116 {y + 6} 140 {y + 6} 158 {y}", "#D9964A", 4) for y in (220, 236)))
    spikes = shape("M108 100L128 46L148 100Z", "#FF9A2E", path("M128 36H150V104H128Z", "#D9620F"))
    head = shape("M70 108C76 80 180 80 186 108C192 128 184 142 178 150C192 176 170 206 128 206C86 206 64 176 78 150C72 142 64 128 70 108Z", red,
                 path("M60 168C84 200 172 200 196 168V214H60Z", red_d) + path("M120 78H136L132 118C130 122 126 122 124 118Z", red_d) + line("M84 102C90 94 100 90 110 89", red_l, 7))
    snout = shape("M88 164C90 146 110 140 128 140C146 140 166 146 168 164C170 176 152 182 128 182C104 182 86 176 88 164Z", red_l, path("M80 168C104 180 152 180 176 168V188H80Z", red), 0.01)
    nostrils = both(oval(112, 156, 5.5, 4, INK))
    mouth = line("M84 170C98 188 158 188 172 170", INK, 5.5) + both(path("M100 181L112 184L104 195Z", WHITE, f'stroke="{INK}" stroke-width="4" stroke-linejoin="round"'))
    eyes = both(shape("M78 116C92 112 108 120 116 134C108 146 82 144 78 116Z", "#FFE14A", oval(101, 130, 4.4, 9, INK) + dot(98, 126, 2, WHITE), 5) + line("M74 110C90 106 106 112 117 126", INK, 8))
    return standard(fins + horns + spikes + body + head + snout + eyes + nostrils + mouth, "#5B2A8C", "#1E0D45", "#FF9A4D",
                    [(36, 62, 2.6, GOLD), (220, 64, 2.6, "#FF9A2E"), (34, 184, 3, GOLD), (222, 186, 2.6, RED)])


# ---------------------------------------------------------------- avatars for real money
# These have real light: metal that reflects, glow, and a bright edge on every part. The free ones stay flat.

def fill_of(*stops, x1=0, y1=0, x2=0, y2=1):
    """A gradient that is written once per picture. Returns the fill."""
    defs, fill = gradient(stops, x1, y1, x2, y2)
    DEFS.append(defs)
    return fill


def gold_metal():
    return fill_of((0, "#FFFBD6"), (0.22, "#FFDC55"), (0.5, "#F5A612"), (0.6, "#B45C06"), (0.72, "#F0A01A"), (1, "#FFE88A"))


def blur(content, r, opacity=1.0, blend="normal"):
    name = f"b{next(ids)}"
    DEFS.append(f'<filter id="{name}" x="-60" y="-60" width="376" height="376" filterUnits="userSpaceOnUse"><feGaussianBlur stdDeviation="{r}"/></filter>')
    return f'<g filter="url(#{name})" opacity="{opacity}" style="mix-blend-mode:{blend}">{content}</g>'


def bloom(content, r=6, opacity=0.9):
    """The content, shining on everything around it."""
    return blur(content, r, opacity, "screen") + blur(content, r / 3, opacity * 0.7, "screen") + content


def edge(d, dx, dy, color, opacity, soft=1.0):
    """The strip of a shape that stays free when the shape moves by dx, dy: light on one side or shadow on the other."""
    name, f = f"m{next(ids)}", f"b{next(ids)}"
    DEFS.append(
        f'<filter id="{f}" x="-60" y="-60" width="376" height="376" filterUnits="userSpaceOnUse"><feGaussianBlur stdDeviation="{soft}"/></filter>'
        f'<mask id="{name}" maskUnits="userSpaceOnUse" x="-60" y="-60" width="376" height="376"><rect x="-60" y="-60" width="376" height="376" fill="#fff"/>'
        f'<path d="{d}" transform="translate({dx} {dy})" fill="#000" filter="url(#{f})"/></mask>'
    )
    return f'<rect x="-60" y="-60" width="376" height="376" fill="{color}" opacity="{opacity}" mask="url(#{name})"/>'


def lit(d, fill, inside="", rim=None, dark="#1A0B4A", width=5, light=0.75, shade=0.42, depth=8):
    """A shape with volume: shadow below, light above, and a coloured light from behind."""
    inner = inside + edge(d, -depth * .35, -depth, dark, shade, 2.4) + edge(d, 1.6, 3.4, WHITE, light, 0.7)
    if rim:
        inner += edge(d, -3, -2.6, rim, 0.9, 0.7)
    return shape(d, fill, inner, width)


def leaf(bx, by, cx, cy, tx, ty, w):
    """A feather or a lock of hair from b to its tip t, bent over c."""
    length = math.hypot(tx - bx, ty - by)
    nx, ny = -(ty - by) / length * w, (tx - bx) / length * w
    return f"M{bx} {by}Q{cx + nx:.1f} {cy + ny:.1f} {tx} {ty}Q{cx - nx:.1f} {cy - ny:.1f} {bx} {by}Z"


def stone(x, y, r, colors, width=3.6):
    """A round cut jewel in a gold setting."""
    light, mid, dark = colors
    corner = lambda i, k: (x + r * k * math.sin(math.radians(i * 45 + 22.5)), y - r * k * math.cos(math.radians(i * 45 + 22.5)))
    tones = (mid, dark, dark, mid, mid, light, light, light)
    facets = ""
    for i in range(8):
        (a, b), (c, d), (e, f), (g, h) = corner(i, 1), corner(i + 1, 1), corner(i + 1, .55), corner(i, .55)
        facets += path(f"M{a:.2f} {b:.2f}L{c:.2f} {d:.2f}L{e:.2f} {f:.2f}L{g:.2f} {h:.2f}Z", tones[i], f'stroke="{tones[i]}" stroke-width=".4"')
    table = "M" + "L".join(f"{a:.2f} {b:.2f}" for a, b in (corner(i, .57) for i in range(8))) + "Z"
    return (
        dot(x, y, r + width + 2.4, INK) + dot(x, y, r + width, gold_metal())
        + dot(x, y, r + .8, INK) + facets + path(table, fill_of((0, light), (1, mid), x2=1))
        + oval(x - r * .3, y - r * .38, r * .3, r * .2, WHITE, f'transform="rotate(-30 {x - r * .3} {y - r * .38})"')
    )


def disc(stops, r):
    """A round plate with a gradient that turns around the middle, like polished metal."""
    return (
        f'<foreignObject x="{128 - r}" y="{128 - r}" width="{2 * r}" height="{2 * r}"><div xmlns="http://www.w3.org/1999/xhtml" '
        f'style="width:{2 * r}px;height:{2 * r}px;border-radius:50%;background:conic-gradient({stops})"></div></foreignObject>'
    )


POLISH = "#FFE27A,#F7B021 8%,#A85205 17%,#FFC93C 26%,#FFF3B0 33%,#E8930F 42%,#9A4A04 52%,#F7B021 60%,#FFE68A 68%,#C06A08 76%,#FFD24A 83%,#FFFDE8 88%,#FFE27A"


def premium(content, center, middle, outer, enamel, jewel, over="", behind="", embers=()):
    """Frame of two polished gold rings with coloured enamel between them. `over` stands out of the frame."""
    defs, fill = (
        f'<radialGradient id="p{(n := next(ids))}" cx=".5" cy=".44" r=".58"><stop offset="0" stop-color="{center}"/>'
        f'<stop offset=".5" stop-color="{middle}"/><stop offset="1" stop-color="{outer}"/></radialGradient>', f"url(#p{n})")
    rays = ""
    for i in range(16):
        a, b = math.radians(i * 22.5 + 4), math.radians(i * 22.5 + 13)
        rays += path(f"M128 118L{128 + 180 * math.sin(a):.1f} {118 - 180 * math.cos(a):.1f}L{128 + 180 * math.sin(b):.1f} {118 - 180 * math.cos(b):.1f}Z", center)
    dust = "".join(bloom(dot(x, y, r, color), r * 1.6) for x, y, r, color in embers)
    enamel_fill = fill_of((0, enamel[0]), (0.5, enamel[1]), (1, enamel[2]), x2=1)
    studs = "".join(
        dot(128 + 117 * math.sin(a), 128 - 117 * math.cos(a), 3.1, "#FFF3B0", f'stroke="{INK}" stroke-width="1.3"')
        for a in (math.radians(v) for v in (45, 67.5, 112.5, 135, 225, 247.5, 292.5, 315))
    )
    ring = "M128 26A102 102 0 1 0 128.1 26Z"
    body = (
        defs + dot(128, 128, 127, INK) + disc(POLISH, 124.5) + dot(128, 128, 120.5, INK) + dot(128, 128, 119.3, enamel_fill)
        + dot(128, 128, 114.8, INK) + disc(POLISH, 113.6) + dot(128, 128, 108.6, INK) + studs
        + round_clip(dot(128, 128, 107, fill) + blur(rays, 1.2, .3, "screen") + behind + dust + content
                     + dot(128, 128, 109, "none", f'stroke="{INK}" stroke-width="9" opacity=".35"'), 106.5)
        + stone(22, 128, 6.5, jewel, 2.6) + stone(234, 128, 6.5, jewel, 2.6)
        + round_clip(over, 127.5)
    )
    wings = both(lit("M114 248C98 250 84 246 74 235C86 237 94 235 100 232C97 229 95 226 94 222C104 228 112 231 121 231Z", gold_metal(), width=4, depth=3))
    return wrap(body + wings + stone(128, 238, 10.5, jewel, 3.2))


JEWEL_RED = ("#FFB3BC", "#F0243F", "#8A0A2A")
JEWEL_BLUE = ("#D2FAFF", "#22B8F5", "#0B4FB0")
JEWEL_PURPLE = ("#F0D2FF", "#A83CF5", "#4C0F9E")
JEWEL_GREEN = ("#D0FFE0", "#17CF6B", "#04723C")


def robo_king():
    gold = gold_metal()
    halo = blur(dot(128, 112, 62, "#7FD4FF"), 20, .75, "screen")
    cape = lit("M10 262C12 214 34 184 78 174L128 226L178 174C222 184 244 214 246 262Z", fill_of((0, "#FF5A68"), (0.5, "#D3153C"), (1, "#7D0626")),
               both(line("M44 204C38 222 36 240 38 262M64 200C60 222 62 240 70 262", "#5E0320", 5, 'opacity=".55"')), rim="#FF9AA8")
    cape += both(line("M76 178L128 230", INK, 15) + line("M76 178L128 230", "#F5A612", 9) + line("M75 176L126 227", "#FFE98A", 3))
    cape += both(stone(66, 184, 10, JEWEL_RED, 3.4))
    collar = lit("M84 176H172L164 212C150 220 106 220 92 212Z", fill_of((0, "#3A62E8"), (1, "#0B1F78")), line("M88 206C106 214 150 214 168 206", "#FFD24A", 5), width=4.5)
    fins = both(lit("M72 116L38 84C36 100 38 112 44 122L30 124C32 138 38 148 48 154L74 160Z", gold, line("M46 100L70 126M42 131L70 142", "#8E4704", 3), width=5, depth=5) + stone(62, 142, 7.5, JEWEL_BLUE, 3))
    helm_fill = fill_of((0, WHITE), (0.45, "#DCE7FB"), (0.62, "#A9BCE6"), (1, "#7F95CC"))
    helm = "M68 110C70 92 92 84 128 84C164 84 186 92 188 110L187 154C184 178 160 198 128 202C96 198 72 178 69 154Z"
    head = lit(helm, helm_fill, path("M69 152L98 168L106 206H60ZM187 152L158 168L150 206H196Z", "#5A6FA6", 'opacity=".45"') + line("M69 152L98 168L104 198M187 152L158 168L152 198", INK, 3), rim="#7FE3FF")
    chin = lit("M106 172H150L144 196C138 203 118 203 112 196Z", gold, path("M128 168H154V206H128Z", "#A85205", 'opacity=".45"'), width=4.5, depth=4)
    glass = "M78 116C94 107 162 107 178 116C182 132 178 148 170 158C158 169 98 169 86 158C78 148 74 132 78 116Z"
    visor = lit(glass, fill_of((0, "#2B3FA8"), (0.45, "#0D1450"), (1, "#050828")), blur(oval(128, 168, 46, 16, "#1FB6FF"), 7, .55, "screen") + path("M92 100H116L92 176H66Z", "#8FB8FF", 'opacity=".22"') + path("M124 100H131L107 176H100Z", "#8FB8FF", 'opacity=".22"'), light=.35, shade=.2, width=5.5)
    eye = path("M91 128L117 132C117 145 111 151 104 150C96 149 90 142 91 128Z", "#2FE6FF") + path("M95 131L113 134C112 142 108 146 104 145C99 144 95 139 95 131Z", "#EFFFFF")
    eyes = bloom(both(eye), 6) + bloom(line("M117 157C124 161 136 160 142 154", "#6FF0FF", 3.6), 4)
    # crown
    back = shape("M68 88C80 70 176 70 188 88C180 104 76 104 68 88Z", "#5E0320", "", 4)
    velvet = lit("M78 92C76 60 100 44 128 42C156 44 180 60 178 92Z", fill_of((0, "#FF4B5C"), (1, "#8A0A2A")), width=4)
    outline = "M66 96L44 42L80 62L94 28L113 55L128 14L143 55L162 28L176 62L212 42L190 96C160 107 96 107 66 96Z"
    facets = "".join(path(d, "#8E4704", 'opacity=".38"') for d in ("M44 42L80 62L78 90L68 96Z", "M94 28L113 55L108 88L98 88Z", "M128 14L143 55L140 88L128 88Z", "M162 28L176 62L170 88L160 88Z", "M212 42L190 96L184 96Z"))
    crown = lit(outline, fill_of((0, "#FFFAD0"), (0.4, "#FFD23C"), (0.8, "#EE960E"), (1, "#B45C06")), facets + line("M56 58L70 84M97 42L102 78M127 28L122 78", "#FFFDE8", 3, 'opacity=".9"'), depth=5)
    band = lit("M65 80C100 92 156 92 191 80L188 103C156 114 100 114 68 103Z", gold, depth=4, width=4.5)
    tips = "".join(ball(x, y, r, c, dot(x - r * .3, y - r * .35, r * .34, WHITE) + edge(f"M{x - r} {y}a{r} {r} 0 1 0 {2 * r} 0a{r} {r} 0 1 0 {-2 * r} 0Z", -1.5, -2, INK, .4), 3.6) for x, y, r, c in ((44, 42, 6, "#22B8F5"), (212, 42, 6, "#22B8F5"), (94, 28, 6.5, "#F0243F"), (162, 28, 6.5, "#F0243F")))
    jewels = stone(128, 97, 9.5, JEWEL_RED, 2.6) + both(stone(100, 95, 5.5, JEWEL_BLUE, 2) + stone(78, 90, 4.5, JEWEL_GREEN, 1.8))
    crown = back + velvet + crown + tips + stone(128, 20, 7, JEWEL_RED, 2.4) + band + jewels + bloom(sparkle(70, 66, 9, WHITE), 3)
    return premium(fins + collar + cape + head + chin + visor + eyes, "#4FA8FF", "#1A45C8", "#060F4A", ("#6FC3FF", "#1650D8", "#0A237A"), JEWEL_BLUE, crown, halo,
                   [(42, 78, 2.6, "#BFEBFF"), (214, 76, 2, "#BFEBFF"), (36, 176, 2, "#BFEBFF"), (220, 178, 2.6, "#BFEBFF"), (52, 60, 1.6, WHITE)])


def golden_phoenix():
    flame = lambda x2=0, y2=1: fill_of((0, "#FFF08A"), (0.35, "#FFB01F"), (0.7, "#F2441F"), (1, "#9C0B33"), x2=x2, y2=y2)
    ruby = lambda x2=0, y2=1: fill_of((0, "#FFB347"), (0.4, "#F2371F"), (1, "#7A0634"), x2=x2, y2=y2)
    ember = lambda: fill_of((0, "#F2551F"), (0.5, "#B81434"), (1, "#5E0636"), x2=1, y2=0)
    def feather(args, fill, spine="#FFF3B0"):
        bx, by, cx, cy, tx, ty, w = args
        return lit(leaf(*args), fill, line(f"M{bx} {by}Q{cx} {cy} {bx + (tx - bx) * .82:.1f} {by + (ty - by) * .82:.1f}", spine, 2.4, 'opacity=".6"'), width=4.5, depth=5)
    fire = blur(dot(120, 118, 74, "#FF7A1F"), 20, .8, "screen")
    wing = "".join(feather(a, ruby(1, 0) if i % 2 else flame(1, 0)) for i, a in enumerate((
        (160, 250, 236, 196, 232, 96, 34), (160, 256, 238, 220, 246, 140, 30), (164, 262, 232, 244, 246, 184, 26))))
    mane = "".join(feather(a, fill) for a, fill in (
        ((120, 150, 52, 150, 8, 92, 38), ember()), ((120, 180, 50, 190, 6, 138, 38), ember()), ((120, 212, 56, 232, 12, 186, 38), ember()),
        ((120, 140, 66, 142, 32, 104, 30), ruby(1, 0)), ((120, 168, 64, 178, 26, 142, 30), ruby(1, 0)), ((120, 198, 68, 214, 32, 184, 30), ruby(1, 0))))
    neck_d = "M108 84C86 102 82 126 88 148C94 174 84 198 60 222L70 262H194C204 226 192 198 174 178C162 164 160 150 168 138Z"
    scales = "".join(
        path(f"M{x - 13} {y}C{x - 13} {y + 20} {x} {y + 26} {x} {y + 26}C{x} {y + 26} {x + 13} {y + 20} {x + 13} {y}Z", c, f'stroke="{INK}" stroke-width="2.6"') + line(f"M{x - 8} {y + 8}C{x - 6} {y + 16} {x - 2} {y + 19} {x} {y + 21}", "#FFF6C4", 2, 'opacity=".8"')
        for row, (y, c) in reversed(list(enumerate(((140, "#FFD23C"), (158, "#FFB01F"), (176, "#FF8A1E"), (194, "#F55A1F"), (212, "#DB2A2A"), (230, "#A8123A")))))
        for x in range(48 + row % 2 * 13, 226, 26))
    neck = lit(neck_d, "#FFC22E", scales, rim="#FFE98A", depth=12)
    head_d = "M180 104C172 72 142 58 114 72C90 86 82 112 90 140C104 156 128 160 150 152C170 146 184 128 180 104Z"
    head = lit(head_d, fill_of((0, "#FFF6B0"), (0.45, "#FFCB2E"), (1, "#F08A12")), rim="#FF8A1E", depth=9)
    cheek = "".join(lit(leaf(*a), flame(1, 0), width=4.2, depth=4) for a in ((152, 146, 116, 170, 84, 164, 17), (156, 142, 118, 154, 88, 140, 15)))
    lower = lit("M160 134C172 138 184 136 194 132C194 145 184 153 170 150C162 148 158 141 160 134Z", fill_of((0, "#C9650A"), (1, "#8E3A04")), width=4.5, depth=4)
    beak = lit("M168 96C194 90 216 108 218 144C208 132 198 132 186 136C174 140 162 138 156 132C152 116 158 102 168 96Z", fill_of((0, "#FFFDE8"), (0.5, "#FFD98A"), (1, "#D9820F")), line("M182 111L189 114", INK, 4.5) , width=5.5, depth=7)
    mask = lit("M176 100C154 82 122 86 98 114C112 110 120 112 128 120C142 130 158 126 168 116Z", fill_of((0, "#F2371F"), (1, "#7A0634")), width=3.6, depth=3, light=.45)
    eye = bloom(path("M130 110C140 98 156 99 166 108C158 119 141 121 130 110Z", "#5FF0FF"), 5) + shape("M130 110C140 98 156 99 166 108C158 119 141 121 130 110Z", "#D9FDFF", dot(151, 108, 7, "#1493E0") + dot(152, 108, 3.6, INK) + dot(149, 105, 2, WHITE), 3.6) + line("M126 109C140 93 158 95 171 106", INK, 6)
    crest = "".join(feather(a, fill) for a, fill in (
        ((122, 118, 62, 106, 24, 66, 34), ember()), ((130, 100, 78, 72, 50, 30, 34), ember()), ((142, 88, 108, 40, 94, 12, 30), ruby()),
        ((126, 108, 74, 90, 38, 58, 26), flame(1, 0)), ((134, 94, 94, 62, 72, 22, 26), flame(1, 1)), ((150, 86, 134, 44, 132, 8, 24), flame())))
    front = feather((166, 88, 140, 58, 98, 66, 17), flame(1, 0))
    return premium(wing + mane + neck, "#FF9A3C", "#B81E5B", "#2E0640", ("#FF8A8A", "#D8143C", "#6E0628"), JEWEL_RED, crest + head + cheek + lower + beak + mask + eye + front, fire,
                   [(200, 58, 2.8, "#FFD98A"), (214, 78, 1.8, "#FFE9A8"), (58, 84, 2, "#FFD98A"), (190, 36, 1.8, WHITE), (204, 180, 2, "#FFD98A")])


def grand_maester():
    velvet = lambda: fill_of((0, "#7A6BFF"), (0.45, "#3F2FD0"), (1, "#1A0F70"))
    gold, beard_fill = gold_metal(), fill_of((0, WHITE), (0.6, "#D5E0FF"), (1, "#8FA2E6"))
    def card(x, y, degrees, color, dark):
        d = "M-18 -29H18A6 6 0 0 1 24 -23V23A6 6 0 0 1 18 29H-18A6 6 0 0 1 -24 23V-23A6 6 0 0 1 -18 -29Z"
        face = f'<rect x="-19" y="-24" width="38" height="48" rx="4" fill="{fill_of((0, color), (1, dark))}"/>' + oval(0, 0, 13, 20, WHITE, 'transform="rotate(24)"') + star(0, 0, 10, color)
        plate = shape(d, WHITE, face + path("M-30 -10L10 -40H24L-30 14Z", WHITE, 'opacity=".28"'), 4)
        return f'<g transform="translate({x} {y}) rotate({degrees})">{path(d, color, "transform=" + chr(34) + "scale(1.12)" + chr(34) + " opacity=" + chr(34) + ".35" + chr(34))}{plate}</g>'
    glow_cards = blur(dot(48, 128, 34, "#5FF0FF") + dot(208, 128, 34, "#5FF0FF"), 13, .7, "screen")
    cards = card(50, 164, -26, "#22B8F5", "#0B4FB0") + card(50, 94, -12, "#F0304A", "#9C0B33") + card(206, 164, 26, "#FFC21F", "#E07A05") + card(209, 102, 12, "#22C765", "#067A3C")
    halo = blur(dot(128, 116, 60, "#58E8FF"), 20, .75, "screen")
    robe = lit("M30 262C36 214 74 194 128 194C182 194 220 214 226 262Z", velvet(), both(line("M92 206C76 216 66 236 62 262", gold, 8) + star(48, 238, 5, "#FFE68A")), rim="#8FD8FF")
    collar = both(lit("M98 214L70 226C58 206 58 180 70 160L92 176Z", velvet(), line("M69 224C58 206 58 182 70 162", GOLD, 5), width=5, depth=5))
    face = shape("M80 112H176V152C176 176 80 176 80 152Z", fill_of((0, "#7A3B4A"), (0.42, "#E8A074"), (1, "#FFD6A8")))
    strands = both(line("M88 166C84 190 94 214 112 232M102 172C100 196 108 216 121 236", "#8C9DE2", 3.6)) + line("M128 184C125 200 131 212 128 230", "#8C9DE2", 3.6)
    beard = lit("M80 134C76 150 66 160 70 178C64 190 72 202 82 204C82 218 96 226 104 226C108 238 120 248 128 256C136 248 148 238 152 226C160 226 174 218 174 204C184 202 192 190 186 178C190 160 180 150 176 134C172 150 162 156 152 156H104C94 156 84 150 80 134Z", beard_fill, strands, rim="#BFF4FF", depth=10)
    moustache = both(lit("M129 162C118 150 98 152 86 164C78 172 70 170 66 163C66 180 80 190 96 186C112 184 124 178 129 169Z", fill_of((0, WHITE), (1, "#AEBEF2")), width=4.5, depth=5))
    nose = lit("M118 142C118 132 138 132 138 142C145 154 141 164 128 164C115 164 111 154 118 142Z", fill_of((0, "#F2AE80"), (1, "#FFC296")), width=4.5, depth=4)
    eye = path("M90 140C96 131 108 132 115 142C108 150 95 150 90 140Z", "#3FE6FF") + path("M95 140C100 135 106 136 110 142C105 146 98 145 95 140Z", "#F2FFFF")
    eyes = both(path("M84 140C92 126 110 126 120 144C110 154 92 154 84 140Z", "#2A1450")) + bloom(both(eye), 6)
    brows = both(lit("M122 138C112 124 94 120 72 126C76 118 84 113 94 113C108 113 120 122 122 138Z", fill_of((0, WHITE), (1, "#C3D0F7")), width=4.2, depth=3))
    hat_d = "M64 112C78 78 88 46 112 24C130 6 162 2 184 20C196 30 198 46 188 54C184 42 172 38 164 46C166 70 180 92 192 112Z"
    stars = star(122, 62, 9, "#FFE68A") + star(148, 78, 5, "#FFF3B0") + star(100, 82, 4.5, "#FFF3B0") + star(142, 32, 5, "#FFF3B0") + star(150, 54, 3, WHITE)
    hat = lit(hat_d, velvet(), path("M150 4C140 40 150 84 166 116H204V4Z", "#120A5C", 'opacity=".4"') + line("M100 62C106 48 114 38 124 30", "#C9C2FF", 5, 'opacity=".8"') + bloom(stars, 3), rim="#8FD8FF")
    brim = lit("M48 116C74 94 182 94 208 116C216 126 208 134 197 131C156 116 100 116 59 131C48 134 40 126 48 116Z", velvet(), width=5, depth=6) + line("M55 124C90 106 166 106 201 124", INK, 6.5) + line("M55 124C90 106 166 106 201 124", "#FFC93C", 3.4)
    band = lit("M72 88C106 77 150 77 184 88L191 109C152 97 104 97 65 109Z", gold, line("M80 97C112 88 144 88 176 97", "#8E4704", 2.4, 'opacity=".7"'), width=4.5, depth=4)
    charm = line("M188 52V62", GOLD, 3) + stone(188, 66, 5.5, JEWEL_BLUE, 2.2)
    hat = hat + band + brim + stone(128, 93, 11, JEWEL_BLUE, 3) + charm + bloom(sparkle(96, 48, 8, WHITE), 3)
    return premium(glow_cards + cards + robe + collar + face + eyes + beard + nose + moustache + brows, "#3FD0F0", "#3A2BB8", "#0E0640", ("#C48CFF", "#6A22D8", "#2C0A78"), JEWEL_PURPLE, hat, halo,
                   [(58, 74, 2.6, "#A8F6FF"), (42, 88, 1.7, WHITE), (212, 82, 2, "#A8F6FF"), (76, 52, 1.7, WHITE), (216, 64, 1.7, "#FFE68A")])


def cyber_samurai():
    gold = gold_metal()
    lacquer = lambda: fill_of((0, "#FF7A78"), (0.35, "#EE1C45"), (1, "#7A0638"))
    steel = lambda: fill_of((0, "#7C86EE"), (0.4, "#3B40A0"), (1, "#121440"))
    neon = "#2FF3FF"
    sun_name = f"s{next(ids)}"
    cuts = "".join(f'<rect x="0" y="{y}" width="256" height="{h}" fill="#000"/>' for y, h in ((112, 2.5), (126, 4), (140, 5.5), (154, 7), (168, 9)))
    DEFS.append(f'<mask id="{sun_name}" maskUnits="userSpaceOnUse" x="0" y="0" width="256" height="256"><rect width="256" height="256" fill="#fff"/>{cuts}</mask>')
    sun = blur(dot(128, 108, 84, "#FF2E8A"), 14, .8, "screen") + f'<g mask="url(#{sun_name})">{dot(128, 106, 84, fill_of((0, "#FFE36A"), (0.45, "#FF6A4D"), (1, "#F01E8C")))}</g>'
    petal = lambda x, y, a, k=1: f'<g transform="translate({x} {y}) rotate({a}) scale({k})">{path("M0 -8C6 -5 7 3 2 8L0 5.500L-2 8C-7 3 -6 -5 0 -8Z", "#FFC4DE", f"stroke={chr(34)}#C2307E{chr(34)} stroke-width={chr(34)}1.4{chr(34)}")}</g>'
    petals = petal(50, 82, 40) + petal(203, 76, -30, .9) + petal(212, 188, 60, .8) + petal(46, 184, -50, .85)
    armor = lit("M34 262C38 216 82 204 128 204C174 204 218 216 222 262Z", steel(), rim=neon)
    collar = both(lit("M126 240L78 204C76 194 80 186 86 180L128 222Z", steel(), line("M82 200L126 236", neon, 3), width=4.8, depth=5))
    shoulders = both(lit("M22 262C18 222 44 204 82 208L92 262Z", lacquer(), "".join(line(f"M16 {y}C40 {y - 8} 70 {y - 8} 98 {y}", "#5E0320", 4.5) + line(f"M16 {y - 3.5}C40 {y - 11.5} 70 {y - 11.5} 98 {y - 3.5}", "#FFC93C", 2.2) for y in (228, 246)), rim="#FF9ACB"))
    # plates at the sides of the helmet, open like wings
    wings = ""
    for x, y, tx, ty in ((86, 152, 44, 196), (84, 134, 30, 158), (84, 114, 24, 112)):
        d = f"M{x} {y - 14}C{x - 20} {y - 12} {tx + 18} {ty - 4} {tx} {ty - 10}C{tx - 2} {ty + 10} {tx + 16} {ty + 22} {x + 4} {y + 18}Z"
        hem = f"M{tx + 2} {ty - 4}C{tx + 4} {ty + 8} {tx + 20} {ty + 16} {x + 4} {y + 12}"
        wings += lit(d, lacquer(), line(hem, "#FFC93C", 4.4), width=4.8, depth=5)
    wings = both(wings)
    hair_fill = fill_of((0, "#1A1650"), (0.5, "#4B3FC4"), (1, "#8F5BFF"))
    lock = lambda args: lit(leaf(*args), hair_fill, line(f"M{args[0]} {args[1]}Q{args[2]} {args[3]} {args[4]} {args[5]}", "#A9A2FF", 2, 'opacity=".55"'), rim=neon, width=4.2, depth=4)
    back_hair = both(lock((92, 120, 62, 170, 78, 226, 20)) + lock((94, 130, 78, 178, 100, 224, 18)))
    neck = shape("M108 186H148V226H108Z", "#C9785C", path("M100 180H156V206C140 214 116 214 100 206Z", "#8A3F48"), 4.5)
    skin = fill_of((0, "#8E4454"), (0.26, "#E99B78"), (0.42, "#FFCFA6"), (1, "#FFE0BF"))
    face = lit("M84 116H172C174 142 172 160 163 176C154 190 141 201 128 206C115 201 102 190 93 176C84 160 82 142 84 116Z", skin,
               path("M128 206C146 198 166 184 174 150V210H128Z", "#D9785E", 'opacity=".28"'), light=0, shade=.18, rim="#FF9AC8", depth=6)
    def eye(flip):
        white = "M89 149C94 136 112 135 119 151C113 162 97 163 89 149Z"
        name = f"c{next(ids)}"
        iris = dot(106, 149, 10, fill_of((0, "#0B4FB0"), (0.5, "#19C4F5"), (1, "#B8FFFF"))) + dot(106, 149.500, 4.2, INK)
        shine = dot(103 if not flip else 109, 144.500, 2.7, WHITE) + dot(108.5 if not flip else 103.5, 151, 1.3, WHITE)
        return (
            blur(dot(106, 148, 11, neon), 5, .55, "screen")
            + f'<clipPath id="{name}"><path d="{white}"/></clipPath><g clip-path="url(#{name})">{path(white, WHITE)}{iris}{shine}{path("M88 134H122V144C110 139 98 140 88 148Z", "#2A1450", f"opacity={chr(34)}.35{chr(34)}")}</g>'
            + path("M84 143C92 131 112 130 122 151C113 141 99 139 91 149C89 147 86 145 84 143Z", INK)
            + path("M86 131C96 122 110 125 121 136L119 141C108 133 97 131 87 136Z", "#1A1650", f'stroke="{INK}" stroke-width="1.5" stroke-linejoin="round"')
        )
    eyes = eye(False) + mirror(eye(True))
    nose = line("M130 168L131.500 172L127.500 173", "#B9604C", 2.6)
    mouth = line("M117 186C124 189.500 134 188.500 142 181.500", INK, 3.4) + line("M141 179.500L144.500 182.500", INK, 2.6)
    marks = bloom(both(line("M89 163L104 169", neon, 3.4) + line("M94 172L104 176", neon, 3)), 3.5)
    dome = lit("M70 122C66 82 92 54 128 54C164 54 190 82 186 122C158 106 98 106 70 122Z", lacquer(),
               line("M128 50V120M100 60C90 80 88 96 90 116M156 60C166 80 168 96 166 116", "#5E0320", 4.5) + line("M131 50V120M103 61C93 80 91 96 93 116M159 61C169 80 171 96 169 116", "#FFC93C", 1.8), rim="#FF9ACB", depth=7)
    bangs = lock((90, 118, 80, 136, 84, 160, 8)) + lock((166, 118, 176, 136, 172, 160, 8)) + lock((122, 114, 120, 132, 126, 150, 8)) + lock((136, 114, 140, 126, 134, 142, 6))
    brim = lit("M58 126C88 98 168 98 198 126L191 138C168 122 146 118 128 130C110 118 88 122 65 138Z", gold, line("M69 128C92 108 116 110 128 119C140 110 164 108 187 128", "#8E4704", 2.2, 'opacity=".7"'), depth=4)
    horn = lit("M124 98C88 96 56 74 57 26C70 52 94 66 126 73Z", gold_metal(), path("M57 26C60 66 90 90 124 94V106H60L40 66Z", "#A85205", 'opacity=".5"') + line("M69 54C80 66 98 75 114 80", "#FFFDE8", 3.2), depth=4)
    crest = both(horn) + stone(128, 86, 12.5, JEWEL_BLUE, 4.6) + bloom(sparkle(74, 58, 9, WHITE), 3)
    return premium(petals + wings + armor + shoulders + back_hair + neck + collar + face + marks + nose + mouth + eyes + bangs + dome + brim, "#FF5AA8", "#6A1FC4", "#150848", ("#FF7ABF", "#C4147A", "#4A0650"), ("#D9FEFF", "#1FD6EE", "#0A6FA8"), crest, sun,
                   [(38, 92, 2.2, "#8FF8FF"), (220, 92, 2.4, "#8FF8FF"), (128, 34, 2, WHITE), (92, 38, 1.6, "#FFD98A"), (168, 36, 1.8, "#FFD98A")])


AVATARS = {
    f.__name__: f
    for f in (bunny, shield, tiger, wolf, rival, ninja, jester, flame, champ, dragon, robo_king, golden_phoenix, grand_maester, cyber_samurai)
}


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else "assets/avatars"
    names = sys.argv[2:] or list(AVATARS)
    os.makedirs(out, exist_ok=True)
    side = SIZE * ZOOM
    with tempfile.TemporaryDirectory() as folder:
        page, shot = os.path.join(folder, "page.html"), os.path.join(folder, "shot.png")
        with open(page, "w", encoding="utf8") as file:
            file.write('<!doctype html><style>*{margin:0}svg{display:block}</style>' + "".join(AVATARS[name]() for name in names))
        subprocess.run(
            ["google-chrome", "--headless=new", "--disable-gpu", "--hide-scrollbars", "--default-background-color=00000000",
             f"--user-data-dir={folder}/chrome", f"--window-size={side},{side * len(names)}", f"--screenshot={shot}", f"file://{page}"],
            check=True, capture_output=True, timeout=120,
        )
        sheet = Image.open(shot).convert("RGBA")
    for i, name in enumerate(names):
        picture = sheet.crop((0, i * side, side, (i + 1) * side)).resize((SIZE, SIZE), Image.LANCZOS)
        picture.save(os.path.join(out, f"{name}.png"), optimize=True)


if __name__ == "__main__":
    main()
