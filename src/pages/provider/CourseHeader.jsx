import { COURSE_TYPES } from '../../lib/courseTypes'
import { DURATION_UNITS } from '../../lib/courseDuration'
import { CURRENCIES } from '../../lib/currencies'
import { CourseImageUpload } from './CourseImageUpload'

export function CourseHeader({ course, canEdit, onSaved, form, setForm, onSubmit, onCreateDraftVersion, creatingDraft, publishedCatalogues, globalCataloguePending, onPushToCatalogue, adminMode = false }) {
  return (
    <div className="bg-card border border-hairline rounded-lg p-6">
      <CourseImageUpload course={course} canEdit={canEdit} onUpdated={onSaved} />

      {course.status === 'approved' && (
        <div className="mb-4 rounded-md border border-hairline bg-paper p-3">
          {course.synopsis && <p className="text-sm text-secondary mb-3">{course.synopsis}</p>}
          <p className="text-sm text-ink mb-2">This published version remains live while you work on the next version.</p>
          <p className="text-sm text-secondary mb-2">
            {publishedCatalogues.length === 0
              ? "Not in any catalogue yet — it's only visible within your organisation."
              : `Published to: ${publishedCatalogues.map((c) => c.name).join(', ')}.`}
          </p>
          {globalCataloguePending && (
            <p role="status" className="text-sm text-gold mb-2">
              Global catalogue submission pending platform approval.
            </p>
          )}
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={onCreateDraftVersion}
              disabled={creatingDraft}
              className="rounded-md border border-hairline text-ink py-1.5 px-3 text-sm font-medium hover:bg-paper"
            >
              {creatingDraft ? 'Creating draft…' : 'Create next version'}
            </button>
            {!adminMode && <button
              type="button"
              onClick={onPushToCatalogue}
              className="rounded-md border border-hairline text-ink py-1.5 px-3 text-sm font-medium hover:bg-paper"
            >
              Push to catalogue
            </button>}
          </div>
        </div>
      )}

      {!canEdit ? (
        course.status !== 'approved' && course.synopsis && <p className="text-sm text-secondary">{course.synopsis}</p>
      ) : (
        <form onSubmit={onSubmit} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm text-secondary mb-1" htmlFor="courseName">
                Name
              </label>
              <input
                id="courseName"
                required
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                className="w-full rounded-md border border-hairline bg-paper px-3 py-2 text-ink focus:outline-none focus:ring-2 focus:ring-moss"
              />
            </div>
            <div>
              <label className="block text-sm text-secondary mb-1" htmlFor="courseType">
                Course type
              </label>
              <select
                id="courseType"
                value={form.courseType}
                onChange={(e) => setForm((f) => ({ ...f, courseType: e.target.value }))}
                className="w-full rounded-md border border-hairline bg-paper px-3 py-2 text-ink focus:outline-none focus:ring-2 focus:ring-moss"
              >
                <option value="">Choose a type…</option>
                {/* A legacy course_type value from before this was a fixed
                    list isn't in COURSE_TYPES -- shown as an extra option
                    so saving doesn't silently blank it out. */}
                {form.courseType && !COURSE_TYPES.includes(form.courseType) && (
                  <option value={form.courseType}>{form.courseType}</option>
                )}
                {COURSE_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm text-secondary mb-1" htmlFor="courseCode">
                Course code / ID
              </label>
              {/* System-generated (set_course_code_trigger, 0113) the moment
                  the course is created -- never hand-entered, so this is a
                  read-only reference the same way AdminProviders/AdminUsers
                  show org_code/user_code, not an editable field. */}
              <p id="courseCode" className="w-full rounded-md border border-hairline bg-paper/60 px-3 py-2 font-mono text-xs text-secondary">
                {form.courseCode || '—'}
              </p>
            </div>
            <div>
              <label className="block text-sm text-secondary mb-1" htmlFor="courseDuration">
                Duration
              </label>
              <div className="flex gap-2">
                <input
                  id="courseDuration"
                  type="number"
                  min="0"
                  step="1"
                  inputMode="numeric"
                  value={form.durationValue}
                  onChange={(e) => setForm((f) => ({ ...f, durationValue: e.target.value }))}
                  className="w-full rounded-md border border-hairline bg-paper px-3 py-2 text-ink focus:outline-none focus:ring-2 focus:ring-moss"
                />
                <label className="sr-only" htmlFor="courseDurationUnit">Duration unit</label>
                <select
                  id="courseDurationUnit"
                  value={form.durationUnit}
                  onChange={(e) => setForm((f) => ({ ...f, durationUnit: e.target.value }))}
                  className="shrink-0 rounded-md border border-hairline bg-paper px-3 py-2 text-ink focus:outline-none focus:ring-2 focus:ring-moss"
                >
                  {DURATION_UNITS.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
                </select>
              </div>
              {form.legacyDuration && (
                <p className="mt-1 text-xs text-secondary">Current: {form.legacyDuration} (set a value above to replace it)</p>
              )}
            </div>
            <div>
              <label className="block text-sm text-secondary mb-1" htmlFor="coursePriceAmount">
                Price
              </label>
              <input
                id="coursePriceAmount"
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                value={form.priceAmount}
                onChange={(e) => setForm((f) => ({ ...f, priceAmount: e.target.value }))}
                placeholder="Leave blank if not specified, 0 if free"
                className="w-full rounded-md border border-hairline bg-paper px-3 py-2 text-ink focus:outline-none focus:ring-2 focus:ring-moss"
              />
            </div>
            <div>
              <label className="block text-sm text-secondary mb-1" htmlFor="coursePriceCurrency">
                Currency
              </label>
              <select
                id="coursePriceCurrency"
                value={form.priceCurrency}
                onChange={(e) => setForm((f) => ({ ...f, priceCurrency: e.target.value }))}
                className="w-full rounded-md border border-hairline bg-paper px-3 py-2 text-ink focus:outline-none focus:ring-2 focus:ring-moss"
              >
                <option value="">Choose a currency…</option>
                {form.priceCurrency && !CURRENCIES.includes(form.priceCurrency) && (
                  <option value={form.priceCurrency}>{form.priceCurrency}</option>
                )}
                {CURRENCIES.map((code) => <option key={code} value={code}>{code}</option>)}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-sm text-secondary mb-1" htmlFor="courseCompletionPolicy">
                Course completion
              </label>
              <select
                id="courseCompletionPolicy"
                value={form.completionPolicy}
                onChange={(e) => setForm((f) => ({ ...f, completionPolicy: e.target.value }))}
                className="w-full rounded-md border border-hairline bg-paper px-3 py-2 text-ink focus:outline-none focus:ring-2 focus:ring-moss"
              >
                <option value="all_content">Complete all content</option>
                <option value="manual">Learner marks the course complete</option>
              </select>
              <p className="mt-1 text-xs leading-relaxed text-secondary">
                {form.completionPolicy === 'manual'
                  ? 'Learners can finish the whole course at any point using a single completion action.'
                  : 'The course completes automatically after every content item is completed or passed.'}
              </p>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-sm text-secondary mb-1" htmlFor="courseSynopsis">
                Synopsis
              </label>
              <textarea
                id="courseSynopsis"
                rows={3}
                value={form.synopsis}
                onChange={(e) => setForm((f) => ({ ...f, synopsis: e.target.value }))}
                className="w-full rounded-md border border-hairline bg-paper px-3 py-2 text-ink focus:outline-none focus:ring-2 focus:ring-moss"
              />
            </div>
          </div>
        </form>
      )}
    </div>
  )
}
