import { useEffect, useRef, useState } from 'react'
import { getCatalogueCourse, listCurrentVersionCatalogues } from '../../lib/admin/catalogue'
import { formFromCourse } from '../../lib/providerCourseForm'

// The course editor's own records: the course version being edited, the
// Info form's values, and the catalogues its live version is in. load is
// returned so the page can reload after saving, publishing or a change to
// the course image.
export function useProviderCourseEditorData(courseId) {
  const [course, setCourse] = useState(null)
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)
  const [error, setError] = useState(null)
  // Name/type/duration/synopsis form state used to live inside CourseHeader
  // (only mounted on the Info tab), with its own Save/Submit buttons. Lifted
  // here so Save/Publish can sit above the tabs and work from either one --
  // a nice side effect is that unsaved edits now survive switching to the
  // Content tab and back, instead of being lost when CourseHeader unmounted.
  const [form, setForm] = useState(null)
  const loadedCourseIdRef = useRef(null)
  // Whichever version is currently live for this course (which may not be
  // the one being edited -- a new draft starts with no publications of its
  // own, 0107) -- surfaced so the publish dialog can warn if publishing
  // with no catalogue selected would pull the course out of a catalogue
  // it's currently visible in.
  const [currentCatalogues, setCurrentCatalogues] = useState([])

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the listed values change; the loaders are recreated every render
  }, [courseId])

  async function load() {
    setLoading(true)
    setError(null)
    try {
      const data = await getCatalogueCourse(courseId)
      if (!data) {
        setNotFound(true)
      } else {
        setCourse(data)
        if (loadedCourseIdRef.current !== data.id) {
          loadedCourseIdRef.current = data.id
          setForm(formFromCourse(data))
        }
        if (data.status === 'draft' || data.status === 'rejected') {
          listCurrentVersionCatalogues(data.version_group_id)
            .then(setCurrentCatalogues)
            .catch(() => setCurrentCatalogues([]))
        }
      }
      return data
    } catch (err) {
      setError(err.message)
      return null
    } finally {
      setLoading(false)
    }
  }

  return { course, loading, notFound, error, form, setForm, currentCatalogues, load }
}
