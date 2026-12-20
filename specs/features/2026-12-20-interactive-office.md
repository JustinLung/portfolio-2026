---
title: Interactive office
status: In progress
owner: ''
created: 2026-12-20
updated: 2026-12-20
---

# Interactive office

## Summary

A small 3D diorama of Justin's real office on the About page. Visitors can orbit the room and
turn the desk lamp on and off. The furniture layout is fixed (`LAYOUT` in `layout.ts`); an earlier
version let visitors drag, rotate and remove pieces, and save the result, but that editing was
removed. The sections below describe that earlier scope. It shows personality and craft (Three.js, interaction design, accessibility) in a
way a paragraph of copy cannot.

## Context

The About page is text, one photo and a work history. The hero already uses WebGL (Threlte), so a
second scene fits the site's progressive-enhancement stance (frontend standards, "Motion
principles"). Related: ADR-015, the settings sheet's Quality control, the command palette.

## Users and jobs

- **User:** A hiring decision-maker, a peer, or a curious visitor on `/about`.
- **Situation:** Reading about Justin and wanting a sense of who they are.
- **Job:** Get a feel for the person and their taste, and play with something for a minute.
- **Success:** They drag the desk or a wardrobe somewhere new, leave, and remember the page.

## Goals

- A recognisable, stylised version of the real room: desk with two monitors by the window, grey
  ergonomic chair, white drawer unit with the TV above, tall white wardrobe, rug, shoe-box shelf.
- Furniture that can be moved with the mouse, the keyboard and on-screen buttons.
- Furniture cannot leave the room or pass through other furniture (the rug and the chair under the
  desk are the exceptions).
- Wall pieces move too: the TV, painting, shelf and window (with its curtains) can be dragged along
  a wall and onto another wall; the TV, painting and shelf also slide up and down. The radiator
  travels with them as its own wall piece. The window cuts its hole in whichever wall it is on.
- Wall pieces and furniture are checked in 3D: a wardrobe cannot be pushed through the TV, and
  wall pieces cannot overlap each other, including around corners.
- The page never depends on it: it loads late, can be switched off, and degrades to text.

## Non-goals

- A photorealistic scene, imported models or textures (everything is generated, so no new assets).
- Free-form rotation. Pieces turn in 90° steps (the chair in 45°) so collisions stay predictable.
- Dragging furniture by touch. Touch can select, rotate and move with the buttons; one-finger
  vertical drags must keep scrolling the page.
- Sharing a layout by link, multiple rooms, or editing the catalogue.
- A header placement. See "Alternatives considered".

## User journey

1. The visitor scrolls the About page. As the section nears the viewport, the scene loads.
2. They orbit (drag the empty space or the room), zoom (wheel / pinch), and hover furniture
   (cursor becomes a grab hand).
3. They drag a piece. It lifts slightly, slides along the floor and stops at walls and other pieces.
   A footprint outline in the accent colour marks the selected piece.
4. They press **Rotate**, **Lamp** or **Reset layout**. Their arrangement persists on reload.
5. Keyboard users pick a piece from the list, then move it with the arrow buttons or with arrow
   keys while the scene is focused, and rotate with `R`.
6. Recovery: **Reset layout** restores the default arrangement; **Reset view** restores the camera.

## Experience specification

### Content and hierarchy

Section `id="office"` between the About block and the work history. Eyebrow "The office", `h2`
"Come in, move things around", one sentence of copy, then the stage, then the controls. Controls, in
order: piece picker (6 furniture + 5 wall toggle buttons), movement pad (4 arrows) with Rotate, then Lamp,
Reset layout, Reset view. A single live region announces results.

### Responsive behavior

- Stage is 4:3 below `md`, 16:10 from `md`, capped at 78svh. The canvas fills it.
- Controls wrap under the stage; the furniture picker scrolls horizontally if it cannot wrap
  (it wraps by default). Targets are at least 44px on coarse pointers.
- The camera distance is set from the stage aspect so the whole room fits when narrow.

### Interaction

- Wall pieces: dragging follows the visible wall under the pointer, so a piece can change walls.
  The window and radiator keep their height. Up/down buttons move TV, painting and shelf by 25 cm;
  Rotate is disabled for wall pieces.
- Pointer (mouse/pen): drag on furniture moves it; drag elsewhere orbits; wheel zooms; click empty
  floor or press `Escape` deselects.
- Touch: tap selects. A horizontal swipe orbits (the canvas uses `touch-action: pan-y`, so vertical
  swipes scroll the page). Move with the buttons.
- Keyboard: the picker buttons use `aria-pressed`. With the scene focused: arrows move the selected
  piece one step (25 cm) relative to the view, `R` rotates, `Escape` deselects.
- Blocked moves (wall or furniture) do not move and are announced as "blocked".
- Cues: `data-uisfx` on buttons; `playSfx('select')` when a piece is picked up and `playSfx('toggle')`
  for the lamp. Everything works with sound off.

### Motion

- **Purpose:** Acknowledge (lift and settle on drag, rotate animation) and orient (camera ease).
- **Trigger:** User input only. The scene renders on demand, never in an idle loop.
- **Behavior:** Pieces ease toward their target at ~15 ms-scale damping, lift 5 cm while dragged.
- **Interruption:** A new input retargets the current animation; unmount cancels the frame loop.
- **Reduced motion:** No damping, lift or rotate tween; pieces jump to their target, camera has no
  inertia. All actions remain available.

### Accessibility

- The canvas is `role="img"` with a label describing the room; it is marked focusable only for
  the keyboard shortcuts, with a visible focus ring.
- Every action is available as a real button. Live region (`role="status"`) announces selection,
  moves, blocks, rotation, lamp and resets.
- Controls are not hidden behind hover. Contrast uses existing tokens.

## States

- Loading: a stage-sized placeholder with "Loading the office…" (no layout shift).
- Off: Quality set to **Off**, or no WebGL: a text description of the room and no controls.
- Error: WebGL context loss swaps to the Off state with a short note.
- Success: the interactive scene.
- Saved layout invalid or colliding (changed catalogue, tampered storage): fall back to defaults.

## Data and content contract

No CMS or API changes. Layout is stored in `localStorage` under `portfolio:office-layout`:
`{ "v": 1, "items": { "<id>": { "x": number, "z": number, "rotation": number } } }`. Values are
validated and clamped on read; any failure loads the defaults. Storage being blocked is ignored.

## Technical approach

### Affected areas

- Routes: `src/routes/about/+page.svelte` (adds the section).
- Components: new `src/lib/components/shared/room-components/` — `Office.svelte` (UI, lifecycle),
  `officeScene.ts` (vanilla Three.js scene, picking, drag, camera), `furniture.ts` (procedural
  builders), `layout.ts` (catalogue, collision, persistence — no Three.js imports).
- Command palette: an "Rearrange the office" action opens `/about#office`.
- Server/data, GraphQL, CSS tokens, assets: none.

### Boundaries and cleanup

- Client only. The component SSRs the heading, copy and placeholder; Three.js is imported
  dynamically when the section is within 300px of the viewport and Quality is not Off.
- Plain Three.js (already a dependency) with `OrbitControls` from `three/addons`; no new package. Threlte is not used:
  the scene is imperative (picking, drag, on-demand frames) and the hero's pointer logic is unrelated.
- One `WebGLRenderer`, disposed with all geometries, materials, textures and listeners on unmount
  or when Quality changes. Quality `low` uses DPR 1 and a smaller shadow map.

### Alternatives considered

- **In the header** (as first suggested): rejected. The header is a 40px navigation bar present on
  every page; a WebGL canvas there would load on every route, fight the hero scene for the GPU, and
  has no room for the controls. The About page already tells the personal story, and the palette
  action plus the About link give a quick way in.
- **Threlte + `@threlte/extras` interactivity:** rejected; adds a dependency for behaviour that is
  small and needs precise control over collisions and on-demand rendering.
- **GLB models:** rejected; heavier, needs assets to be authored, and stylised boxes read as a
  deliberate diorama.

## Acceptance criteria

- [ ] Given `/about`, when the section nears the viewport, then the scene loads and renders the
      default layout with no layout shift and no console errors.
- [ ] Given a piece, when dragged with a mouse, then it follows the pointer on the floor, snaps to a
      5 cm grid, and cannot overlap walls or other solid pieces. The rug never blocks, and the chair
      may overlap the desk.
- [ ] Given the picker, when a piece is chosen and an arrow button is pressed, then it moves 25 cm in
      the pressed on-screen direction, or announces that it is blocked.
- [ ] Given the TV, painting, shelf or window, when dragged, then it follows the wall under the
      pointer (switching walls when the pointer does), cannot overlap another wall piece or furniture
      that reaches its height, and the window's hole moves with it.
- [ ] Given a selected piece, when Rotate (or `R`) is pressed, then it turns one step and stays in the room.
- [ ] Given a changed layout, when the page is reloaded, then the layout is restored; Reset layout
      restores defaults and clears storage.
- [ ] Given Quality is Off, or WebGL is unavailable, then no canvas renders and the text fallback shows.
- [ ] Given reduced motion, then nothing animates, and every action still works.
- [ ] Given the camera rotates so a wall is between the camera and the room, then that wall is hidden.
- [ ] Given touch input, then vertical swipes over the canvas scroll the page.
- [ ] Keyboard-only users can select, move, rotate, toggle the lamp and reset.
- [ ] `/about` has no WCAG A/AA violations (axe) and no new type, lint or build errors.

## Verification plan

- Automated: Playwright (`tests/e2e/office.spec.ts`) for select / move / rotate / persist / reset, and
  the existing axe suite for `/about`.
- Manual functional: drag against every wall and between pieces; rotate in tight spots; reload.
- Responsive: 360, 768, 1280 and 1920 wide.
- Accessibility: keyboard only; screen-reader announcement text.
- Motion/reduced motion: toggle in Settings.
- Performance: no frames while idle (check with the Performance panel); GPU memory stable after
  navigating away and back.
- Data/error states: blocked storage, corrupt JSON, Quality Off, context loss.

## Verification evidence

Complete during implementation.

## Dependencies and risks

- Dependency: `three` (installed), `@types/three` (installed).
- Risk: touch users cannot drag. Mitigation: buttons; revisit if analytics show touch use.
- Risk: the scene looks off with the site's themes. Mitigation: the room has its own lighting and a
  transparent background; only the selection outline uses the accent.
- Risk: bundle weight on `/about`. Mitigation: dynamic import, nothing on other routes.

## Assumptions

- The About page (not the header) is the right home. To validate with the owner.
- Layout is a stylised interpretation of the owner's photo, not a replica; the owner will adjust
  defaults in `layout.ts` to match the planned new arrangement.

## Open questions

- [ ] Should the homepage hero also link to the office? Not blocking.

## Rollout and rollback

Single deploy. Rollback by removing the `<Office />` line from the About page; nothing else depends
on it.

## Decision log impact

Add ADR-015: the office is a vanilla Three.js scene lazy-loaded on the About page, with layout in
`localStorage`.
