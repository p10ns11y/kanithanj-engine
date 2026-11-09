#import "../templates/tokens.typ": *
#import "../templates/probes.typ": layout-bounds, para-span

#let fit = float(sys.inputs.at("fit"))
#let n = int(sys.inputs.at("n"))

#set page(width: 180mm, height: 17mm * 2 + fit * 1pt, margin: (x: margin.x, y: margin.y))
#set text(font: body-font, size: scale.base, hyphenate: false)
#set par(leading: leading * scale.base, spacing: 0pt)

#layout-bounds()
#para-span("p", range(n).map(_ => [alpha]).join(linebreak()))
