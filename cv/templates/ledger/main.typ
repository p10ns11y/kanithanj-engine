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

#let ym(s) = {
  let p = s.split("-")
  if p.len() == 1 { return p.at(0) }
  months.at(int(p.at(1)) - 1) + " " + p.at(0)
}
#let range(from, to) = [#ym(from) – #if to == none [Present] else [#ym(to)]]

#let fill-w(s) = {
  s.replace(regex("\{\{w_([^}]+)\}\}"), m => {
    if lower(m.captures.at(0)) == lower(w) { w + " " } else { "" }
  }).replace("{{w}}", w)
}

#let with-strong(raw-text, raw-strongs) = {
  let text = fill-w(raw-text)
  let strongs = raw-strongs.map(fill-w)
  if strongs.len() == 0 {
    text
  } else {
    let out = ()
    let parts = text.split(strongs.at(0))
    for (i, p) in parts.enumerate() {
      if i > 0 {
        out.push(strong(strongs.at(0)))
      }
      out.push(p)
    }
    out.join()
  }
}

#let summary-text = {
  let raw = fill-w(data.summary.default)
  raw
}

#let cv-link(link-id, url, label) = context {
  let body = link(url)[#text(size: scale.sm, fill: accent)[#label]]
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
  ) // no phone on any CV (KSP-139)
  let link-parts = p.links.map(l => cv-link("link-" + l.label, l.url, l.label))
  [#parts.filter(x => x != "").join(" · ")#if link-parts.len() > 0 [ · ]#link-parts.join([ · ])]
}

#let section-title(name) = block(sticky: true, spacing: space.md)[
  #cv-probe("section-head", id: name)
  #text(size: scale.sm, fill: accent, tracking: 0.08em)[#smallcaps(name)]
  #v(space.xs)
  #line(length: 100%, stroke: 0.35pt + accent.lighten(50%))
]

#let role-block(role-id, title-line, body) = block(breakable: false, spacing: space.sm)[
  #cv-probe("role-start", id: role-id)
  #title-line
  #body
  #cv-probe("role-end", id: role-id)
]

#let exp-role(role) = {
  let dates = align(right)[#text(font: tabular, size: scale.sm, fill: muted)[#range(role.from, role.to)]]
  let head = grid(
    columns: (1fr, auto),
    gutter: space.sm,
    [#text(size: scale.md, font: semibold-font)[#role.title] — #role.org#if "location" in role [ (#role.location)]],
    dates,
  )
  let bullets = role.bullets.map(b => [
    - #with-strong(b.text, b.at("strong", default: ()))
  ])
  role-block(role.id, head, bullets.join())
}

#let ind-role() = {
  let ind = data.independent
  let dates = align(right)[#text(font: tabular, size: scale.sm, fill: muted)[#range(ind.from, ind.to)]]
  let head = grid(
    columns: (1fr, auto),
    gutter: space.sm,
    [#text(size: scale.md, font: semibold-font)[#ind.title] — #ind.org],
    dates,
  )
  let groups = ind.groups.map(g => {
    let items = g.items.map(it => {
      let links = it.at("links", default: ()).map(l => cv-link("ind-" + it.id + "-" + l.label, l.url, l.label))
      let tail = if links.len() > 0 { [ (#links.join([, ]))] } else { [] }
      [- #with-strong(it.text, it.at("strong", default: ()))#tail]
    })
    [
      #text(font: medium-font, size: scale.sm)[#g.title]
      #set list(spacing: space.sm)
      #items.join()
    ]
  })
  for (i, gbody) in groups.enumerate() {
    let title = if i == 0 { head } else { [] }
    role-block("ind-group-" + ind.groups.at(i).id, title, gbody)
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
  #text(size: scale.xl, font: semibold-font)[#data.person.name]
  #v(space.xs)
  #text(size: scale.md, fill: muted)[#data.person.headline]
  #v(space.sm)
  #text(size: scale.sm, fill: muted)[#contact-line()]
]

#v(space.md)

#section-title("Summary")
#cv-probe("section-first", id: "Summary")
#para-span("summary", summary-text)

#section-title("Skills")
#cv-probe("section-first", id: "Skills")
#for g in data.skills [
  #text(font: medium-font)[#g.group:] #g.items.join(", ")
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
    [#text(font: medium-font)[#ed.degree], #ed.institution],
    align(right)[#text(font: tabular, size: scale.sm, fill: muted)[#range(ed.from, ed.to)]],
  )
]

#section-title("Publications")
#cv-probe("section-first", id: "Publications")
#for (i, pub) in data.publications.enumerate() [
  - #para-span(
    "pub-" + str(i) + "-" + str(pub.year),
    [#pub.title (#pub.venue, #str(pub.year))],
  )
]

#context [
  #doc-end-probe(counter(page).get().first())
]
