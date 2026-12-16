// The Info form's values as saved on the course -- the starting form, and
// what the current form is compared against to show unsaved changes.
export function formFromCourse(data) {
  return {
    name: data.name,
    courseCode: data.course_code ?? '',
    provider: data.provider ?? '',
    courseType: data.course_type ?? '',
    // Legacy free-text duration (pre-structured, or never parsed back
    // apart -- see courseDuration.js) shown as a read-only hint when there's
    // no structured value/unit to prefill the picker from, rather than
    // guessing at parsing it.
    legacyDuration: data.duration_value == null ? (data.duration ?? '') : '',
    durationValue: data.duration_value ?? '',
    durationUnit: data.duration_unit ?? 'hours',
    synopsis: data.synopsis ?? '',
    priceAmount: data.price_amount ?? '',
    priceCurrency: data.price_currency ?? '',
    completionPolicy: data.completion_policy ?? 'all_content',
  }
}
