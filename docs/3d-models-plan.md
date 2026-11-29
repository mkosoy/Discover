# 3D Object Model Pass — Deep Plan

## Goal
Replace abstract layer dots with recognizable low-poly 3D models so users can tell a plane from a satellite from a ship at a glance. Objects must read correctly at multiple zoom levels.

## Objects to model (priority order)
1. **Aircraft** (military + civilian layers): fuselage (elongated capsule), swept main wings, tail fin, horizontal stabilizers. Military slightly larger/angular. Orientation: nose along heading when known, tangent to sphere otherwise.
2. **Ships**: hull with tapered bow, superstructure block amidships/aft, waterline orientation tangent to sphere. Color by type if available in AIS data.
3. **Satellites**: bus box + bilateral solar panel wings. ISS gets hero treatment: truss spine, panel arrays, module cluster — recognizable silhouette.
4. **Rockets** (launch ascent windows): slender tapered cylinder + engine flare during ascent.
5. **Volcanoes**: cone with crater notch for active volcano hotspots.
6. Keep dots for: quakes (subterranean points), fires (flame sprite/cone hybrid optional), wildlife (small upright animal glyph optional), aurora (existing ring visual is right).

## Technical approach
- Build geometries once per type via merged BufferGeometry primitives (BufferGeometryUtils.mergeGeometries), then InstancedMesh per type for performance — one draw call per category.
- Per-instance matrix composes: position (latLon), orientation quaternion (surface normal + heading), scale.
- Altitude ladder: ships at surface, aircraft ~1.38-1.40, satellites ~1.5+.
- Fade scale by camera distance so models never become noise at planet zoom-out; recognizable at continent zoom.
- Mobile perf budget: max ~1500 total instances; thin layers on coarse pointers.

## Adversarial testing checklist
- Zoom extremes: planet view (no clutter), continent view (recognizable), close-up (not gigantic)
- Edge cases: objects near poles (orientation singularity), dateline crossing, overlapping clusters
- Mobile: frame rate on physical device, touch rotation near objects, chip toggles correctly remove/add models
- Dark/light side readability (models must not vanish in terminator shadow — slight emissive)
- Regression: tap targets for signals/cameras still win over model instances; double-tap place-read unaffected
