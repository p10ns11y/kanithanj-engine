#import "../tokens.typ": *
#import "../probes.typ": *

#let data-file = sys.inputs.data
#let data = if data-file.starts-with("/") {
  json(data-file)
} else {
  json("../../" + data-file)
}
#let w = sys.inputs.at("w", default: "SI")
#let months = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")

#let w-slot = "{{w_" + lower(w) + "}}"

#let apply-w(text) = {
  text
    .replace("{{w}}", w)
    .replace(w-slot, w)
}

#let nonempty(s) = {
  if s == none { false } else if type(s) == str and s.trim() == "" { false } else { true }
}

#let ym(s) = {
  if s == none {
    none
  } else if s.contains("-") {
    let p = s.split("-")
    months.at(int(p.at(1)) - 1) + " " + p.at(0)
  } else {
    str(s)
  }
}

#let range(from, to) = {
  let end = if to == none { [Present] } else { ym(to) }
  [#ym(from) – #end]
}

#let with-strong(text, strongs) = {
  let t = apply-w(text)
  if strongs.len() == 0 {
    t
  } else {
    let phrase = apply-w(strongs.at(0))
    let out = ()
    let parts = t.split(phrase)
    for (i, p) in parts.enumerate() {
      if i > 0 {
        out.push(strong(phrase))
      }
      out.push(p)
    }
    out.join()
  }
}

#let summary-text = apply-w(data.summary.default)

#let cv-link(link-id, url, label) = context {
  let clean = label.trim()
  let body = link(url)[#text(size: scale.sm, fill: accent)[#clean]]
  let w-box = measure(body).width
  box[#body]
  box-width-probe(link-id, w-box)
  cv-probe("link-url", id: link-id, extra: (url: url))
}

#let contact-line() = {
  let p = data.person
  let parts = (
    p.location,
    p.email,
    p.at("phone", default: none),
  ).filter(nonempty)
  let link-parts = p.links.map(l => cv-link("link-" + l.label, l.url, l.label))
  let sep = [ · ]
  let core = parts.map(x => [#x]).join(sep)
  if link-parts.len() == 0 {
    core
  } else if parts.len() == 0 {
    link-parts.join(sep)
  } else {
    [#core#sep#link-parts.join(sep)]
  }
}

#let section-title(name) = block(sticky: true, spacing: space.md)[
  #cv-probe("section-head", id: name)
  #text(size: scale.sm, fill: accent, tracking: 0.08em)[#smallcaps(name)]
  #v(space.xs)
  #line(length: 100%, stroke: 0.35pt + accent.lighten(50%))
]

#let role-head(role-id, title-line) = block(breakable: false, spacing: space.xs)[
  #cv-probe("role-start", id: role-id)
  #title-line
  #cv-probe("role-end", id: role-id)
]

#let role-dates(from, to) = align(right)[#text(font: tabular, size: scale.sm, fill: muted)[#range(from, to)]]

#let exp-role(role) = {
  let dates = role-dates(role.from, role.at("to", default: none))
  let map = role.at("map_link", default: none)
  let org-tail = if map != none {
    [ — #cv-link("map-" + role.id, map, "map")]
  } else {
    []
  }
  let head = grid(
    columns: (1fr, auto),
    gutter: space.sm,
    align: (left + horizon, right + horizon),
    [#text(size: scale.md, weight: "semibold")[#role.title] — #role.org#if "location" in role [ (#role.location)]#org-tail],
    dates,
  )
  let bullets = role.bullets.map(b => [
    - #with-strong(b.text, b.at("strong", default: ()))
  ])
  role-head(role.id, head)
  block(breakable: true, spacing: space.sm)[#bullets.join()]
}

#let ind-role() = {
  let ind = data.independent
  let dates = role-dates(ind.from, ind.at("to", default: none))
  let head = grid(
    columns: (1fr, auto),
    gutter: space.sm,
    align: (left + horizon, right + horizon),
    [#text(size: scale.md, weight: "semibold")[#ind.title] — #ind.org],
    dates,
  )
  role-head("independent", head)
  for g in ind.groups {
    let items = g.items.map(it => {
      let links = it.at("links", default: ()).map(l => cv-link("ind-" + it.id + "-" + l.label.trim(), l.url, l.label))
      let tail = if links.len() > 0 { [(#links.join([, ]))] } else { [] }
      [- #with-strong(it.text, it.at("strong", default: ()))#tail]
    })
    block(breakable: true, spacing: space.sm)[
      #text(weight: "medium", size: scale.sm)[#g.title]
      #items.join()
    ]
  }
}

#set page(
  paper: "a4",
  margin: (x: margin.x, y: margin.y),
  fill: white,
)
#set text(font: body-font, size: scale.base, fill: black, hyphenate: false)
#set par(justify: false, spacing: space.sm, leading: leading * scale.base)

#layout-bounds()

#align(center)[
  #cv-probe("name", id: data.person.name)
  #text(size: scale.xl, weight: "semibold")[#data.person.name]
  #v(space.xs)
  #text(size: scale.md, fill: muted)[#data.person.headline]
  #v(space.sm)
  #text(size: scale.sm, fill: muted)[#contact-line()]
]

#v(space.md)

#section-title("Summary")
#cv-probe("section-first", id: "Summary")
#summary-text

#section-title("Skills")
#cv-probe("section-first", id: "Skills")
#for g in data.skills [
  #text(weight: "medium")[#g.group:] #g.items.join(", ")
  #v(space.xs)
]

#section-title("Independent")
#cv-probe("section-first", id: "Independent")
#ind-role()

#section-title("Experience")
#cv-probe("section-first", id: "Experience")
#for role in data.experience [
  #exp-role(role)
  #v(space.xs)
]

#section-title("Education")
#cv-probe("section-first", id: "Education")
#for ed in data.education [
  #grid(
    columns: (1fr, auto),
    gutter: space.sm,
    align: (left + horizon, right + horizon),
    [#text(weight: "medium")[#ed.degree], #ed.institution],
    role-dates(ed.from, ed.at("to", default: none)),
  )
]

#section-title("Publications")
#cv-probe("section-first", id: "Publications")
#for pub in data.publications [
  - #pub.title (#pub.venue, #str(pub.year))
]

#context [
  #doc-end-probe(counter(page).get().first())
]
