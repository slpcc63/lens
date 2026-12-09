# Cruise Control brand set: original SVG artwork, written to <out>/svg.
import math, sys, os
out = sys.argv[1]; os.makedirs(f'{out}/svg', exist_ok=True)
NIGHT, PANEL, CYAN, BLUE, VIOLET, AMBER, INK = '#0B1023', '#1A2247', '#22D3EE', '#3B82F6', '#A855F7', '#FFB547', '#E8ECF8'

def star_points(cx, cy, ro, ri, rot=-90):
    pts = []
    for i in range(10):
        r = ro if i % 2 == 0 else ri
        a = math.radians(rot + i * 36)
        pts.append(f'{cx + r*math.cos(a):.2f},{cy + r*math.sin(a):.2f}')
    return ' '.join(pts)

def grad(id_, x1=0, y1=0, x2=1, y2=1, stops=((0, CYAN), (.5, BLUE), (1, VIOLET))):
    s = ''.join(f'<stop offset="{o}" stop-color="{c}"/>' for o, c in stops)
    return f'<linearGradient id="{id_}" x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}">{s}</linearGradient>'

def arc(cx, cy, r, a0, a1):
    p = lambda a: (cx + r*math.cos(math.radians(a)), cy + r*math.sin(math.radians(a)))
    (x0, y0), (x1, y1) = p(a0), p(a1)
    large = 1 if (a1 - a0) % 360 > 180 else 0
    return f'M{x0:.2f} {y0:.2f} A{r} {r} 0 {large} 1 {x1:.2f} {y1:.2f}'

# App mark: a cruise dial. 3/4 gauge arc in the brand gradient, needle set
# just past center (cruising), amber hub. Simple enough to read at 16 px.
def mark(size_hint='large'):
    sw = 11 if size_hint == 'large' else 14
    ticks = '' if size_hint != 'large' else ''.join(
        f'<line x1="{50+30*math.cos(math.radians(a)):.1f}" y1="{54+30*math.sin(math.radians(a)):.1f}" x2="{50+25*math.cos(math.radians(a)):.1f}" y2="{54+25*math.sin(math.radians(a)):.1f}" stroke="#ffffff55" stroke-width="2.5" stroke-linecap="round"/>'
        for a in (165, 210, 255, 300, 345, 390))
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<defs>{grad('g', 0, 1, 1, 0)}<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{PANEL}"/><stop offset="1" stop-color="{NIGHT}"/></linearGradient></defs>
<rect x="2" y="2" width="96" height="96" rx="24" fill="url(#bg)"/>
<path d="{arc(50, 54, 34, 135, 405)}" fill="none" stroke="url(#g)" stroke-width="{sw}" stroke-linecap="round"/>
{ticks}<line x1="50" y1="54" x2="{50+27*math.cos(math.radians(-60)):.2f}" y2="{54+27*math.sin(math.radians(-60)):.2f}" stroke="#fff" stroke-width="{8 if size_hint=='large' else 10}" stroke-linecap="round"/>
<circle cx="50" cy="54" r="{8 if size_hint=='large' else 10}" fill="{AMBER}"/>
</svg>'''

# Filled "crystalline" favorite star, drawn to pair with the supplied hollow
# star: same rounded five-point shape and cyan-to-violet gradient, with faceted
# light and a luminous center.
def star_filled():
    pts = star_points(50, 53, 41, 19)
    facets = ''
    inner = [(50 + 19*math.cos(math.radians(-90+36+i*72)), 53 + 19*math.sin(math.radians(-90+36+i*72))) for i in range(5)]
    outer = [(50 + 41*math.cos(math.radians(-90+i*72)), 53 + 41*math.sin(math.radians(-90+i*72))) for i in range(5)]
    for i in range(5):
        ox, oy = outer[i]; ix, iy = inner[i]
        facets += f'<polygon points="50,53 {ox:.2f},{oy:.2f} {ix:.2f},{iy:.2f}" fill="#ffffff" opacity="{0.28 if i in (0,4) else 0.14}"/>'
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<defs>{grad('s', .1, .05, .9, .95)}<radialGradient id="core" cx="50%" cy="53%" r="32%"><stop offset="0" stop-color="#ffffff" stop-opacity=".95"/><stop offset=".35" stop-color="#c8f6ff" stop-opacity=".55"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient>
<clipPath id="c"><polygon points="{pts}"/></clipPath><filter id="glow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="2.4"/></filter></defs>
<polygon points="{pts}" fill="{BLUE}" stroke="{BLUE}" stroke-width="9" stroke-linejoin="round" opacity=".55" filter="url(#glow)"/>
<polygon points="{pts}" fill="url(#s)" stroke="url(#s)" stroke-width="9" stroke-linejoin="round"/>
<g clip-path="url(#c)">{facets}</g>
<circle cx="50" cy="53" r="26" fill="url(#core)"/>
</svg>'''

def ui(body, color=INK):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="{color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">{body}</svg>'

gear = ''.join(f'<line x1="{12+6.5*math.cos(math.radians(a)):.2f}" y1="{12+6.5*math.sin(math.radians(a)):.2f}" x2="{12+9.5*math.cos(math.radians(a)):.2f}" y2="{12+9.5*math.sin(math.radians(a)):.2f}" stroke-width="3"/>' for a in range(0, 360, 45))
icons = {
  'mark': mark('large'), 'mark-small': mark('small'), 'favorite-active': star_filled(),
  'settings': ui(f'<circle cx="12" cy="12" r="6.2"/><circle cx="12" cy="12" r="2.4"/>{gear}'),
  'help': ui('<circle cx="12" cy="12" r="9.5"/><path d="M9.3 9.3a2.8 2.8 0 1 1 3.9 2.6c-.8.4-1.2 1-1.2 1.9v.4"/><circle cx="12" cy="17.2" r=".4" fill="#E8ECF8"/>'),
  'close': ui('<path d="M6 6l12 12M18 6L6 18"/>'),
  'pause': ui('<path d="M9 6v12M15 6v12"/>', CYAN),
  'play': ui('<path d="M8 5.5v13l10.5-6.5z" fill="#FFB547"/>', AMBER),
  'add': ui('<path d="M12 6v12M6 12h12"/>', CYAN),
  'remove': ui('<path d="M6 12h12"/>', '#FF8FA3'),
  'check': ui('<path d="M5 12.5l4.5 4.5L19 7.5"/>', CYAN),
  'refresh': ui('<path d="M19 12a7 7 0 1 1-2.05-4.95M19 5v4h-4"/>'),
}
for name, svg in icons.items(): open(f'{out}/svg/{name}.svg', 'w').write(svg)
print('wrote', len(icons))
