# People and portrait mode

Use `PEOPLE_AND_PORTRAIT` when a recognizable human is the primary subject, including author photos,
staff portraits, profile images, headshots, recurring synthetic characters, and identity-preserving
edits of a supplied person. This is a workflow mode layered over the existing FAL operations; it is
not a provider endpoint or an `image_edit` mode value.

## 1. Lock person type, use, and display contract

Classify the subject before composing the prompt:

| Person contract | Required routing |
| --- | --- |
| New synthetic person | Generate from text or use treatment references only. Do not imply that reference identity should survive. |
| Recurring synthetic identity | Use an approved prior portrait as an `identity-reference`; record which visible identity traits must remain stable. |
| Real supplied person | Require an authorized local identity asset and use `identity-reference` or a bounded prepared edit. Preserve provenance and do not broaden the intended use. |

Record the destination, whether the person is named or anonymous, intended apparent age band, framing,
wardrobe boundary, environment, realism target, final display dimensions, and paid stages. If the image
will represent a named author, employee, expert, customer, or testimonial source, establish whether the
person is real or synthetic before spending. Image generation does not authorize publishing a synthetic
identity as documentary proof of employment, credentials, authorship, testimony, nationality, age, or
lived experience.

Nationality, ethnicity, and exact age are not visually provable. Treat them as character-brief context,
not a pixel-verification claim. Describe visible complexion, hair, age cues, styling, and regional setting
separately when those details matter; do not use stereotypes as a shortcut.

## 2. Route references without identity leakage

- A treatment reference teaches framing, light, background, camera finish, styling restraint, or image
  quality. Explicitly say to create a new person and not reproduce the reference face.
- An identity reference teaches the face or recurring person. Name the traits that must survive and the
  changes that are permitted.
- A prepared edit input already owns identity, pose, crop, and protected pixels. Ask for one bounded
  transformation and inspect whether the provider changed anything outside it.
- A source asset may supply clothing, setting, or another visible element, but its presence does not grant
  identity or publishing rights.

Do not label one input as both treatment and identity merely because it is convenient. Role separation is
part of the request and the prompt.

## 3. Compose for an individual person and a believable capture

Use the shared five-part prompt structure, then make the portrait-specific choices explicit:

1. **Person:** one concrete adult or child as requested; apparent age band; visible traits; expression;
   pose; and one or two individual variations such as mild asymmetry, naturally uneven teeth, flyaway
   hair, under-eye texture, or small skin variation. Preserve dignity. Do not turn imperfection into an
   exaggerated defect inventory.
2. **Environment:** a materially believable place with restrained incidental evidence. For a plain wall,
   describe paint or drywall texture, slight tonal variation, ordinary marks, a wall plane, or a soft
   subject shadow rather than asking for a perfect seamless field.
3. **Light:** name a plausible source and its direction. Prefer motivated window or room light, modest
   falloff, nonidentical catchlights, and an ordinary white balance when candid or directory realism is
   wanted. Do not request studio imperfection merely by stacking negative terms.
4. **Camera:** specify the intended capture result: ordinary phone or digital camera, eye-level or handheld
   position, plausible lens perspective, depth of field, restrained sharpness, and modest exposure. Use
   polished studio language only when the brief actually wants it.
5. **Output:** compose for the real final crop and display size. Author images that will appear at 96 to
   720 pixels should be inspected there; extra source resolution is not itself realism.

Write desired visible states positively. A useful realism prompt describes a normal person in a normal
capture situation; it does not need dozens of prohibitions about beauty, symmetry, skin, lenses, and light.

## 4. Generate one representative person

Choose the ordinary operation from `SKILL.md` after the person contract is locked:

- new person with no reference: text-only generation;
- new person borrowing capture treatment: reference-conditioned scene with treatment-reference pixels;
- recurring or real identity in a new scene: reference-conditioned scene or source composition with an
  explicit identity reference and protected traits;
- existing approved portrait needing one bounded material, background, crop, or lighting change:
  controlled edit with one prepared input.

Check the request against the tool's description first, then submit one authorized request. Do not generate a set until one person
passes the portrait review. A technically valid response is only a downloaded candidate.

## 5. Run the portrait realism review

Inspect the original pixels at native size, a face crop, and every meaningful delivery size. For a profile
or author image, include a 360-pixel or smaller square. In this assistant inspection is `view_image` on the
returned address: ask about each item below by name, and tell Alex which sizes and crops only he can check. Review:

- identity and intended apparent age, including drift from any protected reference;
- eye direction, pupil shape, sclera, catchlights, eyelids, lashes, and eyebrow transitions;
- mouth, tooth count and spacing, lip edges, smile tension, ears, hairline, flyaways, and face-neck joins;
- hands, accessories, glasses, and clothing boundaries when visible;
- skin variation across forehead, cheeks, nose, neck, and ears without plastic smoothing or repeated pore
  stamps;
- whether the expression and head position feel physically held rather than facially pasted;
- whether light direction agrees across face, hair, clothing, wall, and shadows;
- wall or environmental material, edge transitions, depth, repeated marks, and suspicious empty perfection;
- crop, microcontrast, sharpening, noise, compression, and thumbnail behavior.

Record `accept`, `revise`, or `reject` and name the visible evidence. Do not call a portrait final because
the prompt mentioned realism or because the output is high resolution.

## 6. Diagnose synthetic appearance before another paid pass

Classify the dominant defect: identity, anatomy, expression, skin/surface, lighting, environment, capture,
crop, or encoding. Change the smallest owning layer:

- reject and regenerate malformed anatomy, wrong identity, wrong apparent age, or a fundamentally false
  expression;
- use one bounded controlled edit when the approved person is intact but the background, material, crop,
  or motivated light is wrong;
- use a precision upscaler when enlargement and faithful detail are the job;
- use a generative upscaler only when missing microdetail is the diagnosed problem, with conservative face
  creativity and a new identity/face-crop review because it can invent details;
- use deterministic finishing only after the person, anatomy, expression, light, and environment already
  pass. It can reduce synthetic polish but cannot rescue a failed face.

This assistant has no upscaler and no deterministic finishing helper. When one of those is the diagnosed
fix, say so and keep the approved provider output.

Preserve every paid attempt. A user-authorized revision is not permission for automatic rerolls or an
unbounded chain of edits and upscales.

## 7. Deterministic finishing is not available here

The crop, resize and restrained finishing helper is not part of this assistant. Deliver the approved
provider output and say that the final crop and finish for the display size are still to be done.

## 8. Deliver with truthful identity and state labels

Separate the provider original, edited or upscaled candidates, approved master, and web derivative. Report
the person contract, FAL operation/model, reference roles, request count, known versus estimated cost,
portrait-review verdict, dimensions, and remaining limits. A generated person
may be a visually approved synthetic portrait; that does not prove a real biography or authorize public
misrepresentation.
