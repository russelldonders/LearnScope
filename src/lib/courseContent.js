import JSZip from 'jszip'
import { supabase } from './supabaseClient'

const BUCKET = 'course-content'

// Rejects anything that could resolve outside the uploaded package's own
// folder once joined onto a path -- a manifest href or zip entry name
// containing a ".." segment or starting with "/" would otherwise let
// scormLaunchUrl's `${storage_path}/${launch_path}` concatenation resolve
// (the browser normalizes ../ against the URL path) into a *different*
// resource's storage folder, defeating the "unlisted by uuid" model draft
// content otherwise relies on (see 0071's migration comment).
function isSafeRelativePath(p) {
  if (!p || p.startsWith('/') || p.startsWith('\\')) return false
  return !p.split(/[/\\]/).some((segment) => segment === '..')
}

// An organisation's whole content library (video/file/SCORM), independent
// of which courses it's attached to -- see 0073's migration comment for why
// this moved off course_content_items (one row per course) to
// content_resources (one row per org, reusable via course_content_links).
export async function listOrganisationResources(organisationId) {
  const { data, error } = await supabase
    .from('content_resources')
    .select('*')
    .eq('organisation_id', organisationId)
    .order('created_at', { ascending: false })
  if (error) throw error
  const latestByGroup = new Map()
  const publishedByGroup = new Map()
  for (const resource of data ?? []) {
    const groupId = resource.version_group_id ?? resource.id
    const current = latestByGroup.get(groupId)
    if (!current || (resource.version_number ?? 1) > (current.version_number ?? 1)) latestByGroup.set(groupId, resource)
    if (resource.is_current_published) publishedByGroup.set(groupId, resource)
  }
  // A draft version hides its published sibling from this list (only the
  // latest version per group is returned) -- surfaced here so the UI can
  // still show a provider that something is live for learners right now,
  // distinct from the draft they're looking at.
  return [...latestByGroup.values()].map((resource) => {
    const groupId = resource.version_group_id ?? resource.id
    const published = publishedByGroup.get(groupId)
    return {
      ...resource,
      publishedVersionNumber: published && published.id !== resource.id ? published.version_number : null,
    }
  })
}

export async function listPublishedOrganisationResources(organisationId) {
  const { data, error } = await supabase
    .from('content_resources')
    .select('*')
    .eq('organisation_id', organisationId)
    .eq('status', 'published')
    .eq('is_current_published', true)
    .order('created_at', { ascending: false })
  if (error) throw error
  return data ?? []
}

export async function listResourceVersions(resourceId) {
  const { data: resource, error: resourceError } = await supabase
    .from('content_resources')
    .select('version_group_id')
    .eq('id', resourceId)
    .single()
  if (resourceError) throw resourceError
  const { data, error } = await supabase
    .from('content_resources')
    .select('*')
    .eq('version_group_id', resource.version_group_id)
    .order('version_number', { ascending: false })
  if (error) throw error
  return data ?? []
}

export async function createResourceDraftVersion(resourceId) {
  const { data, error } = await supabase.rpc('create_resource_draft_version', { p_resource_id: resourceId })
  if (error) throw error
  return data
}

export async function publishResourceVersion(resourceId) {
  const { error } = await supabase.rpc('publish_resource_version', { p_resource_id: resourceId })
  if (error) throw error
}

// Saves an edit made to a page from inside a course (the course editor's
// "Edit page"). A draft page is updated in place. A published page can't be
// edited directly, so the edit becomes a new page version: it's created
// from the current published version, given the edited content, linked
// into this course in place of the old version (only this link -- other
// courses, including this course's own live version, keep the version they
// already use), then published. `item` is a listCourseResources() entry.
export async function saveCoursePageEdit(item, title, pageContent) {
  if (item.status === 'draft') return updatePageResource(item.id, title, pageContent)
  if (!item.is_current_published) {
    throw new Error('This course uses an older version of this page. Edit the latest version from the Resources library instead.')
  }
  let draftId
  try {
    draftId = await createResourceDraftVersion(item.id)
  } catch (err) {
    if (/already has a draft/i.test(err.message ?? '')) {
      throw new Error('This page already has an unpublished draft in the Resources library. Publish or remove that draft first, then edit it here.')
    }
    throw err
  }
  const saved = await updatePageResource(draftId, title, pageContent)
  const { data: relinked, error } = await supabase
    .from('course_content_links')
    .update({ resource_id: draftId })
    .eq('id', item.linkId)
    .select('id')
  if (error) throw error
  if (!relinked?.length) throw new Error("Couldn't attach the new page version to this course.")
  await publishResourceVersion(draftId)
  return { ...saved, status: 'published', is_current_published: true }
}

// Resources attached to one specific course, in that course's own order --
// the same resource can appear (independently ordered) in more than one
// course's list, since attachment is many-to-many. Each returned object is
// the resource itself plus `linkId` (the course_content_links row id,
// needed to unlink), `position` (order within its section), and
// `sectionId` (0078) -- callers that don't care about section grouping
// (e.g. CourseLearn's flat prev/next sequencing) can just ignore it.
export async function listCourseResources(courseId) {
  const { data, error } = await supabase
    .from('course_content_links')
    .select('id, position, section_id, resource:content_resources(*)')
    .eq('course_id', courseId)
    .order('position')
  if (error) throw error
  return (data ?? []).map((link) => ({
    ...link.resource,
    linkId: link.id,
    position: link.position,
    sectionId: link.section_id,
  }))
}

// A package lesson in the learner's own course, to open again from a
// session of it on the timeline. Null once the course isn't theirs or the
// lesson is no longer in it (say, a newer version of the course replaced it).
export async function findCourseLessonToReopen(userId, courseId, itemId) {
  const { data: course, error } = await supabase
    .from('courses')
    .select('id, catalogue_course_id')
    .eq('id', courseId)
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw error
  if (!course?.catalogue_course_id) return null
  const item = (await listCourseResources(course.catalogue_course_id)).find((row) => row.id === itemId)
  return item && (item.type === 'xapi' || item.type === 'cmi5') ? { item, courseId: course.id } : null
}

// -- course_sections (0078): named, ordered groups of a course's content --

export async function listCourseSections(courseId) {
  const { data, error } = await supabase
    .from('course_sections')
    .select('id, title, instructions, position')
    .eq('course_id', courseId)
    .order('position')
  if (error) throw error
  return data ?? []
}

async function nextSectionPosition(courseId) {
  const { count, error } = await supabase
    .from('course_sections')
    .select('id', { count: 'exact', head: true })
    .eq('course_id', courseId)
  if (error) throw error
  return count ?? 0
}

export async function createCourseSection(courseId, title) {
  const position = await nextSectionPosition(courseId)
  const { data, error } = await supabase
    .from('course_sections')
    .insert({ course_id: courseId, title: title.trim(), position })
    .select()
    .single()
  if (error) throw error
  return data
}

export async function updateCourseSection(sectionId, { title, instructions }) {
  const { error } = await supabase
    .from('course_sections')
    .update({ title: title.trim(), instructions: instructions.trim() || null })
    .eq('id', sectionId)
  if (error) throw error
}

// Deletes the section only -- any content still linked into it stays
// attached to the course (course_content_links.section_id is "on delete set
// null", 0078), it just becomes ungrouped rather than being detached.
export async function deleteCourseSection(sectionId) {
  const { error } = await supabase.from('course_sections').delete().eq('id', sectionId)
  if (error) throw error
}

// Persists a complete drag-and-drop order. Positions are normalized to a
// contiguous sequence so repeated reorders cannot leave gaps behind. One
// statement server-side, so the whole order saves or none of it does.
export async function reorderCourseSections(sections) {
  const { error } = await supabase.rpc('reorder_course_sections', { p_section_ids: sections.map((section) => section.id) })
  if (error) throw error
}

async function nextLinkPosition(sectionId) {
  const { count, error } = await supabase
    .from('course_content_links')
    .select('id', { count: 'exact', head: true })
    .eq('section_id', sectionId)
  if (error) throw error
  return count ?? 0
}

export async function linkResourceToCourse(courseId, resourceId, sectionId) {
  const position = await nextLinkPosition(sectionId)
  const { error } = await supabase
    .from('course_content_links')
    .insert({ course_id: courseId, resource_id: resourceId, section_id: sectionId, position })
  if (error) throw error
}

export async function reorderContentLinks(sectionItems, sectionId = sectionItems[0]?.sectionId ?? null) {
  if (sectionItems.length === 0) return
  const { error } = await supabase.rpc('reorder_course_content_links', {
    p_section_id: sectionId,
    p_link_ids: sectionItems.map((item) => item.linkId),
  })
  if (error) throw error
}

// Detaches a resource from this course -- the resource itself (and any
// other course it's attached to) is untouched, matching the "unlinking
// doesn't delete the underlying record" rule everywhere else in this app.
export async function unlinkResourceFromCourse(linkId) {
  const { error } = await supabase.from('course_content_links').delete().eq('id', linkId)
  if (error) throw error
}

// Served through the app's own domain (vercel.json's /course-content/*
// proxy to the storage bucket), not Supabase's own public URL -- SCORM
// content run in an iframe needs to be same-origin with the parent page for
// window.parent.API to be reachable at all (cross-origin, the browser
// blocks that property access outright, no matter what CORS headers say).
// Video/file use the same scheme too, for one consistent URL shape.
//
// The proxy is a plain vercel.json `routes` external-URL rewrite rather
// than a Vercel function/middleware -- both were tried and both failed for
// the same reason: this project's zero-config Vite routing serves the SPA
// shell instead of a function for "navigate"-type requests (exactly what an
// iframe's src load is), even when the path matches a real function route.
// `routes` isn't subject to that, since it's a raw proxy rule rather than a
// function invocation. Its `transforms` force the right Content-Type on the
// html/js/css/json/xml/svg extensions Supabase's public bucket endpoint
// otherwise serves back as text/plain (an anti-phishing measure with no
// upload-time or query-string opt-out --
// https://github.com/orgs/supabase/discussions/39110), and also strip
// Supabase's own `Content-Security-Policy: default-src 'none'; sandbox`
// response header on those same extensions -- a second, independent layer
// of the same anti-abuse hardening, which otherwise blocks all script
// execution for the document regardless of the embedding iframe's own
// sandbox tokens (CSP `sandbox` is additive/more-restrictive, never less).
// For the document types (html/htm, svg, xml) it's replaced rather than
// just stripped: `sandbox allow-scripts allow-forms`, the same tokens the
// players' own iframe sandbox grants. Inside a player that changes nothing,
// but a malicious upload navigated to directly, top-level, now also gets an
// opaque origin -- so it can run, but can't read this app's localStorage
// (the Supabase session) or cookies. Every other extension gets a plain
// `sandbox` policy too, since Supabase echoes whatever content type the
// uploader chose (e.g. application/xhtml+xml); PDFs are forced to
// application/pdf instead, as browsers won't render a sandboxed PDF. An
// isolated content origin would still be the stronger long-term fix.
function publicUrlFor(path) {
  return `${import.meta.env.VITE_MOBILE_ORIGIN || ''}/course-content/${path}`
}

const PAGE_MEDIA_MAX_BYTES = 50 * 1024 * 1024

export async function uploadPageMediaAsset(organisationId, file, mediaType) {
  if (!organisationId || !file) throw new Error('Choose a file to upload.')
  const expectedPrefix = mediaType === 'video' ? 'video/' : 'image/'
  if (!file.type?.startsWith(expectedPrefix)) {
    throw new Error(`Choose ${mediaType === 'video' ? 'a video' : 'an image'} file.`)
  }
  if (file.size > PAGE_MEDIA_MAX_BYTES) throw new Error('Uploads must be 50 MB or smaller.')

  const rawExtension = file.name.split('.').pop()?.toLowerCase() || ''
  const extension = /^[a-z0-9]{1,10}$/.test(rawExtension) ? `.${rawExtension}` : ''
  const path = `${organisationId}/page-media/${crypto.randomUUID()}${extension}`
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, {
    cacheControl: '31536000',
    contentType: file.type,
    upsert: false,
  })
  if (error) throw error
  return { url: publicUrlFor(path), storagePath: path }
}

export async function removePageMediaAsset(storagePath) {
  if (!storagePath) return
  const { error } = await supabase.storage.from(BUCKET).remove([storagePath])
  if (error) throw error
}

export function contentFileUrl(item) {
  return publicUrlFor(item.storage_path)
}

// Shared by SCORM and xAPI packages alike -- both are "storage_path folder
// + launch_path entry file" content, just launched differently (SCORM via
// window.API, xAPI via URL query params -- see ScormPlayer.jsx/
// XapiPlayer.jsx).
export function scormLaunchUrl(item) {
  if (!item.launch_path) return null
  return publicUrlFor(`${item.storage_path}/${item.launch_path}`)
}

// SCORM packages are commonly built by authoring tools whose bundled
// dependencies (this "imc Express" demo included -- an i18next-style
// language detector, going by its own console banner) unconditionally probe
// localStorage/sessionStorage/document.cookie at startup, with no fallback
// for any of them being unavailable -- and inside the sandboxed iframe
// (deliberately no allow-same-origin; see ScormPlayer.jsx), accessing any
// of them throws a SecurityError, uncaught, which stops the package's own
// script before it renders anything. Fetches the launch page itself (a
// normal same-origin fetch from this unsandboxed page -- no different from
// the browser's own request for it) and injects an in-memory shim for all
// three plus a <base> tag (so the package's own relative asset paths still
// resolve correctly once loaded via srcdoc instead of src) at the very
// start of <head>, before any of the package's own script/link tags. The
// shim is a plain classic <script> (not type="module"), which blocks HTML
// parsing until it runs, guaranteeing it executes before any later script
// in the document -- including deferred module scripts, which only run
// after parsing finishes. Add more shimmed APIs here if another package
// trips over something else the same way (indexedDB is a likely next one).
//
// srcdoc necessarily discards the loaded document's own URL (it becomes
// about:srcdoc, with no query string) -- fine for SCORM, which never reads
// its launch URL and talks to window.parent.API instead, but NOT usable for
// xAPI, whose launch convention (ADL Launch) requires the endpoint/auth/
// actor/registration/activity_id it reads from its own location.search to
// still be there. Only call this for SCORM.
const STORAGE_SHIM_SCRIPT = `<script>(function(){
  function memoryStorage(){
    var data = new Map();
    return {
      getItem: function(k){ return data.has(k) ? data.get(k) : null; },
      setItem: function(k, v){ data.set(String(k), String(v)); },
      removeItem: function(k){ data.delete(k); },
      clear: function(){ data.clear(); },
      key: function(i){ return Array.from(data.keys())[i] ?? null; },
      get length(){ return data.size; },
    };
  }
  try { Object.defineProperty(window, 'localStorage', { value: memoryStorage(), configurable: true }); } catch (e) {}
  try { Object.defineProperty(window, 'sessionStorage', { value: memoryStorage(), configurable: true }); } catch (e) {}
  try {
    var cookieJar = {};
    Object.defineProperty(document, 'cookie', {
      configurable: true,
      get: function(){
        return Object.keys(cookieJar).map(function(k){ return k + '=' + cookieJar[k]; }).join('; ');
      },
      set: function(v){
        var str = String(v);
        var eq = str.indexOf('=');
        if (eq === -1) return;
        cookieJar[str.slice(0, eq).trim()] = str.slice(eq + 1).split(';')[0];
      },
    });
  } catch (e) {}
})();</` + `script>`

export async function fetchShimmedLaunchDoc(launchUrl) {
  const res = await fetch(launchUrl)
  if (!res.ok) throw new Error(`Could not load launch page (${res.status}).`)
  const html = await res.text()

  const baseHref = new URL(launchUrl, window.location.origin)
  baseHref.pathname = baseHref.pathname.slice(0, baseHref.pathname.lastIndexOf('/') + 1)
  const injected = `<base href="${baseHref.href}">${STORAGE_SHIM_SCRIPT}`

  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, (match) => `${match}${injected}`)
  if (/<html[^>]*>/i.test(html)) return html.replace(/<html[^>]*>/i, (match) => `${match}${injected}`)
  return injected + html
}

// SCORM items track their own progress via ScormPlayer's window.API
// (LMSSetValue/LMSCommit/LMSFinish); this is for video/file items, which
// have no runtime of their own -- just a plain "the learner said they're
// done" marker. Progress is keyed by resource id, not by course -- a
// resource watched/completed once stays completed wherever else it's
// attached, rather than tracking a separate completion per course.
export async function listContentProgress(userId, resourceIds) {
  if (resourceIds.length === 0) return {}
  const { data, error } = await supabase
    .from('course_content_progress')
    .select('content_item_id, status, score')
    .eq('user_id', userId)
    .in('content_item_id', resourceIds)
  if (error) throw error
  return Object.fromEntries((data ?? []).map((p) => [p.content_item_id, p]))
}

// Aggregates course_content_progress across one or more catalogue courses at
// once -- a tile grid of many enrolled courses needs every course's percent
// in one page load, not one query per course. Returns
// { [catalogueCourseId]: { completed, total } }; a catalogue course with no
// linked resources yet (or not passed in) is simply absent from the result,
// since there's nothing meaningful to show a percentage for. Reuses
// listContentProgress's own "what counts as complete" rule (status set and
// not 'not_attempted') rather than re-deriving it here.
export async function listCourseProgressByCatalogueId(catalogueCourseIds, userId) {
  const ids = [...new Set(catalogueCourseIds.filter(Boolean))]
  if (ids.length === 0) return {}

  const { data: links, error } = await supabase
    .from('course_content_links')
    .select('course_id, resource_id')
    .in('course_id', ids)
  if (error) throw error

  const resourceIds = [...new Set((links ?? []).map((l) => l.resource_id))]
  const progressByResourceId = await listContentProgress(userId, resourceIds)

  const result = {}
  for (const link of links ?? []) {
    const entry = result[link.course_id] ?? (result[link.course_id] = { completed: 0, total: 0 })
    entry.total += 1
    const status = progressByResourceId[link.resource_id]?.status
    if (status && status !== 'not_attempted') entry.completed += 1
  }
  return result
}

export async function markContentComplete(resourceId, userId) {
  const { error } = await supabase.from('course_content_progress').upsert(
    { content_item_id: resourceId, user_id: userId, status: 'completed', updated_at: new Date().toISOString() },
    { onConflict: 'content_item_id,user_id' }
  )
  if (error) throw error
}

export async function saveContentScore(resourceId, userId, score, passed) {
  const numericScore = Math.max(0, Math.min(100, Math.round(Number(score) || 0)))
  const { error } = await supabase.from('course_content_progress').upsert(
    { content_item_id: resourceId, user_id: userId, status: passed ? 'passed' : 'failed', score: numericScore, updated_at: new Date().toISOString() },
    { onConflict: 'content_item_id,user_id' }
  )
  if (error) throw error
}

export async function uploadVideoResource(organisationId, userId, file, title) {
  return uploadSingleFileResource(organisationId, userId, file, title, 'video')
}

export async function uploadScreenRecordingResource(organisationId, userId, file, title) {
  return uploadSingleFileResource(organisationId, userId, file, title, 'screen_recording')
}

// Rebuilds a bare embed URL from a YouTube/Vimeo watch link ourselves,
// rather than storing (and later using as an iframe src) whatever the
// provider actually pasted -- an allowlisted host plus an id we extracted
// keeps arbitrary query-string content out of the stored URL, so there's no
// path from a crafted link to embedding a different, attacker-chosen page.
function externalVideoEmbedUrl(url) {
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    throw new Error('Enter a valid video URL.')
  }
  const host = parsed.hostname.replace(/^www\./, '')

  if (host === 'youtube.com' || host === 'm.youtube.com') {
    const id = parsed.pathname === '/watch' ? parsed.searchParams.get('v') : parsed.pathname.match(/^\/(?:embed|shorts)\/([^/?]+)/)?.[1]
    if (id) return `https://www.youtube.com/embed/${id}`
  }
  if (host === 'youtu.be') {
    const id = parsed.pathname.slice(1)
    if (id) return `https://www.youtube.com/embed/${id}`
  }
  if (host === 'vimeo.com') {
    const id = parsed.pathname.match(/^\/(\d+)/)?.[1]
    if (id) return `https://player.vimeo.com/video/${id}`
  }
  if (host === 'player.vimeo.com') {
    const id = parsed.pathname.match(/^\/video\/(\d+)/)?.[1]
    if (id) return `https://player.vimeo.com/video/${id}`
  }

  throw new Error('Only YouTube and Vimeo links are supported.')
}

export async function addExternalVideoResource(organisationId, userId, url, title) {
  const embedUrl = externalVideoEmbedUrl(url.trim())
  const { data, error } = await supabase
    .from('content_resources')
    .insert({
      organisation_id: organisationId,
      type: 'external_video',
      title: title?.trim() || url.trim(),
      external_url: embedUrl,
      created_by: userId,
    })
    .select()
    .single()
  if (error) throw error
  return data
}

function normalizedWebUrl(value) {
  const input = value.trim()
  let parsed
  try {
    parsed = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`)
  } catch {
    throw new Error('Enter a valid web address.')
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Enter an HTTP or HTTPS web address.')
  return parsed.href
}

export async function addWebResource(organisationId, userId, url, title) {
  const normalizedUrl = normalizedWebUrl(url)
  const { data, error } = await supabase
    .from('content_resources')
    .insert({
      organisation_id: organisationId,
      type: 'web_url',
      title: title?.trim() || new URL(normalizedUrl).hostname,
      external_url: normalizedUrl,
      created_by: userId,
    })
    .select()
    .single()
  if (error) throw error
  return data
}

export async function createPageResource(organisationId, userId, title, pageContent) {
  const { data, error } = await supabase
    .from('content_resources')
    .insert({
      organisation_id: organisationId,
      type: 'page',
      title: title.trim(),
      page_content: pageContent,
      created_by: userId,
    })
    .select()
    .single()
  if (error) throw error
  return data
}

export async function updatePageResource(resourceId, title, pageContent) {
  const { data, error } = await supabase
    .from('content_resources')
    .update({ title: title.trim(), page_content: pageContent, updated_at: new Date().toISOString() })
    .eq('id', resourceId)
    .eq('type', 'page')
    .select()
    .single()
  if (error) throw error
  return data
}

// Non-destructive video edit (trim/filter/speed/overlays, 0087) -- see
// videoEdit.js for the stored shape. Applied at playback time only; never
// touches the uploaded file or storage.
export async function updateVideoEdit(resourceId, videoEdit) {
  const { data, error } = await supabase
    .from('content_resources')
    .update({ video_edit: videoEdit })
    .eq('id', resourceId)
    .select()
    .single()
  if (error) throw error
  return data
}

export async function uploadFileResource(organisationId, userId, file, title) {
  return uploadSingleFileResource(organisationId, userId, file, title, 'file')
}

async function uploadSingleFileResource(organisationId, userId, file, title, type) {
  const itemId = crypto.randomUUID()
  const path = `${organisationId}/${itemId}/${file.name}`
  const { error: uploadError } = await supabase.storage
    .from(BUCKET)
    .upload(path, file, { contentType: file.type })
  if (uploadError) throw uploadError

  const { data, error } = await supabase
    .from('content_resources')
    .insert({
      id: itemId,
      organisation_id: organisationId,
      type,
      title: title?.trim() || file.name,
      storage_path: path,
      file_name: file.name,
      created_by: userId,
    })
    .select()
    .single()
  if (error) throw error
  return data
}

// Shared by SCORM and xAPI uploads -- both ship as a zip of many
// interlinked files (html/js/css/images) referencing each other by
// relative path, so there's no single "the file" to upload; every entry is
// extracted client-side (JSZip) and uploaded individually under one folder.
// Also used for packages a learner adds to a skill (skillResources.js),
// unpacked under learners/<their id>/ in the same bucket.
export async function uploadZipEntries(zip, folderPrefix) {
  const entries = Object.values(zip.files).filter((entry) => !entry.dir)
  for (const entry of entries) {
    if (!isSafeRelativePath(entry.name)) {
      throw new Error(`This package contains an unsafe file path ("${entry.name}") and can't be uploaded.`)
    }
    const blob = await entry.async('blob')
    const { error: uploadError } = await supabase.storage
      .from(BUCKET)
      .upload(`${folderPrefix}/${entry.name}`, blob, { contentType: guessContentType(entry.name) })
    if (uploadError) throw uploadError
  }
}

// Opens a SCORM ('scorm') or xAPI ('xapi') package zip and finds its launch
// page from the manifest, throwing a readable error if it isn't one.
export async function readPackage(zipFile, type) {
  const zip = await JSZip.loadAsync(zipFile)
  const scorm = type === 'scorm'
  const manifestEntry = zip.file(scorm ? /^imsmanifest\.xml$/i : /^tincan\.xml$/i)[0]
  if (!manifestEntry) {
    throw new Error(scorm
      ? 'This doesn\'t look like a SCORM package — no imsmanifest.xml found in the zip.'
      : 'This doesn\'t look like an xAPI package — no tincan.xml found in the zip.')
  }
  const manifestXml = await manifestEntry.async('string')
  const launchPath = scorm ? parseScormLaunchPath(manifestXml) : parseTincanLaunchPath(manifestXml)
  if (!launchPath) {
    throw new Error(`Could not determine a launch page from ${scorm ? 'imsmanifest.xml' : 'tincan.xml'}.`)
  }
  return { zip, launchPath }
}

// SCORM 1.2/2004 packages -- the manifest tells us which extracted file is
// the actual launch page.
export async function uploadScormResource(organisationId, userId, zipFile, title) {
  const { zip, launchPath } = await readPackage(zipFile, 'scorm')

  const itemId = crypto.randomUUID()
  const folderPrefix = `${organisationId}/${itemId}`
  await uploadZipEntries(zip, folderPrefix)

  const { data, error } = await supabase
    .from('content_resources')
    .insert({
      id: itemId,
      organisation_id: organisationId,
      type: 'scorm',
      title: title?.trim() || zipFile.name,
      storage_path: folderPrefix,
      file_name: zipFile.name,
      launch_path: launchPath,
      created_by: userId,
    })
    .select()
    .single()
  if (error) throw error
  return data
}

// xAPI (Tin Can) packages -- same zip-of-files shape as SCORM, but the
// manifest is tincan.xml, not imsmanifest.xml, and its schema is simpler
// (one or more <activity><launch> entries; the first activity's launch is
// used, matching how a content_resources row represents one launchable
// thing). Played back via XapiPlayer.jsx, which speaks the launch URL +
// LRS convention rather than SCORM's window.API.
export async function uploadXapiResource(organisationId, userId, zipFile, title) {
  const { zip, launchPath } = await readPackage(zipFile, 'xapi')

  const itemId = crypto.randomUUID()
  const folderPrefix = `${organisationId}/${itemId}`
  await uploadZipEntries(zip, folderPrefix)

  const { data, error } = await supabase
    .from('content_resources')
    .insert({
      id: itemId,
      organisation_id: organisationId,
      type: 'xapi',
      title: title?.trim() || zipFile.name,
      storage_path: folderPrefix,
      file_name: zipFile.name,
      launch_path: launchPath,
      created_by: userId,
    })
    .select()
    .single()
  if (error) throw error
  return data
}

// cmi5 packages -- same zip-of-files shape as SCORM/xAPI, but the manifest
// is cmi5.xml (a <courseStructure> of <block>s and <au>s, not imsmanifest's
// <organizations> or tincan's <activity>). Played back via Cmi5Player.jsx,
// which reuses XapiPlayer.jsx's own simplified launch (see that file) --
// this is not a spec-compliant cmi5 fetch-URL/token-exchange launch.
export async function uploadCmi5Resource(organisationId, userId, zipFile, title) {
  const zip = await JSZip.loadAsync(zipFile)

  const manifestEntry = zip.file(/^cmi5\.xml$/i)[0]
  if (!manifestEntry) {
    throw new Error('This doesn\'t look like a cmi5 package — no cmi5.xml found in the zip.')
  }
  const manifestXml = await manifestEntry.async('string')
  const launchPath = parseCmi5LaunchPath(manifestXml)
  if (!launchPath) {
    throw new Error('Could not determine a launch page from cmi5.xml.')
  }

  const itemId = crypto.randomUUID()
  const folderPrefix = `${organisationId}/${itemId}`
  await uploadZipEntries(zip, folderPrefix)

  const { data, error } = await supabase
    .from('content_resources')
    .insert({
      id: itemId,
      organisation_id: organisationId,
      type: 'cmi5',
      title: title?.trim() || zipFile.name,
      storage_path: folderPrefix,
      file_name: zipFile.name,
      launch_path: launchPath,
      created_by: userId,
    })
    .select()
    .single()
  if (error) throw error
  return data
}

// Takes the first <au> (assignable unit) found anywhere in the course
// structure, however deeply nested under <block> elements -- same
// "represents one launchable thing" simplification as parseTincanLaunchPath
// below, just for cmi5's own manifest shape.
function parseCmi5LaunchPath(manifestXml) {
  const doc = new DOMParser().parseFromString(manifestXml, 'application/xml')
  if (doc.querySelector('parsererror')) return null

  const au = doc.getElementsByTagName('au')[0]
  const href = au?.getElementsByTagName('url')[0]?.textContent?.trim()
  return href && isSafeRelativePath(href) ? href : null
}

// Takes the first <activity>'s <launch> element -- multi-activity packages
// exist, but a content_resources row always represents one launchable
// thing, same as SCORM's single launch_path.
function parseTincanLaunchPath(manifestXml) {
  const doc = new DOMParser().parseFromString(manifestXml, 'application/xml')
  if (doc.querySelector('parsererror')) return null

  const launch = doc.getElementsByTagName('launch')[0]
  const href = launch?.textContent?.trim()
  return href && isSafeRelativePath(href) ? href : null
}

// A stable activity identifier derived from our own resource id, rather
// than trusting whatever `id` an uploaded package's tincan.xml happens to
// declare -- an uploaded manifest is untrusted content, and activity
// identity is what statements key off of, so it shouldn't be sourced from
// data the uploader controls.
export function xapiActivityId(resource) {
  return `https://learnscope.app/xapi/activities/${resource.id}`
}

// One row per "launch" -- see 0079_xapi_resources.sql for why this exists
// (the package authenticates its own statement submissions with this
// session's token, not a Supabase session). courseId is optional: previewing
// a resource from the org's library, not yet attached to an enrolled
// course, has no course context.
export async function createXapiLaunchSession(resourceId, userId, courseId = null) {
  const { data, error } = await supabase
    .from('xapi_launch_sessions')
    .insert({ resource_id: resourceId, user_id: userId, course_id: courseId })
    .select('id, token, registration')
    .single()
  if (error) throw error
  return data
}

// Walks <organizations>/<organization identifier="{default}">, depth-first,
// for the first <item> carrying an identifierref, then resolves that to its
// <resource href="...">. Falls back to the first webcontent resource's href
// if the organizations structure is missing/malformed, since some
// real-world packages are non-conformant here.
function parseScormLaunchPath(manifestXml) {
  const doc = new DOMParser().parseFromString(manifestXml, 'application/xml')
  if (doc.querySelector('parsererror')) return null

  const resources = doc.getElementsByTagName('resource')
  const resourceHrefById = new Map()
  for (const resource of resources) {
    const id = resource.getAttribute('identifier')
    const href = resource.getAttribute('href')
    if (id && href) resourceHrefById.set(id, href)
  }

  const organizations = doc.getElementsByTagName('organizations')[0]
  if (organizations) {
    const defaultOrgId = organizations.getAttribute('default')
    const orgs = organizations.getElementsByTagName('organization')
    const defaultOrg = [...orgs].find((o) => o.getAttribute('identifier') === defaultOrgId) ?? orgs[0]
    if (defaultOrg) {
      const items = defaultOrg.getElementsByTagName('item')
      for (const item of items) {
        const ref = item.getAttribute('identifierref')
        if (ref && resourceHrefById.has(ref)) {
          const href = resourceHrefById.get(ref)
          return isSafeRelativePath(href) ? href : null
        }
      }
    }
  }

  const fallback = resourceHrefById.values().next().value ?? null
  return fallback && isSafeRelativePath(fallback) ? fallback : null
}

function guessContentType(filename) {
  const ext = filename.split('.').pop()?.toLowerCase()
  const map = {
    html: 'text/html', htm: 'text/html', js: 'application/javascript', css: 'text/css',
    json: 'application/json', xml: 'application/xml', png: 'image/png', jpg: 'image/jpeg',
    jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', mp3: 'audio/mpeg', mp4: 'video/mp4',
  }
  return map[ext] || 'application/octet-stream'
}

// Recursively removes every object under a resource's storage prefix --
// storage.list() only returns one folder level at a time, so this walks the
// tree for SCORM items (many nested files); video/file items are a single
// path so this resolves in one call.
const LIST_PAGE_SIZE = 1000

async function listAllEntries(prefix) {
  const entries = []
  let offset = 0
  while (true) {
    const { data, error } = await supabase.storage.from(BUCKET).list(prefix, { limit: LIST_PAGE_SIZE, offset })
    if (error) throw error
    entries.push(...(data ?? []))
    if (!data || data.length < LIST_PAGE_SIZE) break
    offset += LIST_PAGE_SIZE
  }
  return entries
}

export async function removeStorageFolder(prefix) {
  const entries = await listAllEntries(prefix)
  if (entries.length === 0) {
    await supabase.storage.from(BUCKET).remove([prefix])
    return
  }
  const filePaths = []
  for (const entry of entries) {
    const entryPath = `${prefix}/${entry.name}`
    if (entry.id === null) {
      await removeStorageFolder(entryPath)
    } else {
      filePaths.push(entryPath)
    }
  }
  if (filePaths.length > 0) {
    const { error: removeError } = await supabase.storage.from(BUCKET).remove(filePaths)
    if (removeError) throw removeError
  }
}

// Deletes the resource itself (and its storage files) -- not just an
// attachment. course_content_links rows referencing it cascade-delete at
// the DB level (0073), so it disappears from every course it was attached
// to, not just the one you were looking at when you deleted it.
export async function deleteResource(resource) {
  if (!['external_video', 'web_url', 'page', 'lti'].includes(resource.type)) {
    const { count, error: countError } = await supabase
      .from('content_resources')
      .select('id', { count: 'exact', head: true })
      .eq('storage_path', resource.storage_path)
      .neq('id', resource.id)
    if (countError) throw countError
    if (count === 0) await removeStorageFolder(resource.storage_path)
  }
  const { error } = await supabase.from('content_resources').delete().eq('id', resource.id)
  if (error) throw error
}

// LTI 1.1 tool config -- org-scoped, reusable across every course/resource
// that launches it (0090's lti_consumer migration). name/launchUrl/
// consumerKey are readable by any org member (they need to pick a tool
// when attaching a resource); the consumer secret lives in a separate,
// admin-only table and is written but never read back through this file
// -- see lti_tool_secrets' own RLS policy for why.
export async function listLtiTools(organisationId) {
  const { data, error } = await supabase
    .from('lti_tools')
    .select('id, name, launch_url, consumer_key, created_at')
    .eq('organisation_id', organisationId)
    .order('name')
  if (error) throw error
  return data ?? []
}

export async function createLtiTool(organisationId, userId, { name, launchUrl, consumerKey, consumerSecret }) {
  const { data, error } = await supabase
    .from('lti_tools')
    .insert({ organisation_id: organisationId, name: name.trim(), launch_url: launchUrl.trim(), consumer_key: consumerKey.trim(), created_by: userId })
    .select()
    .single()
  if (error) throw error
  // Two inserts, not one RPC -- a failure here leaves a tool with no
  // secret, which the "Update secret" flow below can always fill in
  // afterwards, so there's no genuinely broken/unrecoverable state to
  // guard against with a transaction.
  const { error: secretError } = await supabase
    .from('lti_tool_secrets')
    .insert({ tool_id: data.id, consumer_secret: consumerSecret.trim() })
  if (secretError) throw secretError
  return data
}

export async function updateLtiTool(id, { name, launchUrl, consumerKey }) {
  const { data, error } = await supabase
    .from('lti_tools')
    .update({ name: name.trim(), launch_url: launchUrl.trim(), consumer_key: consumerKey.trim(), updated_at: new Date().toISOString() })
    .eq('id', id)
    .select()
    .single()
  if (error) throw error
  return data
}

// Upsert rather than update -- a tool created before this flow existed (or
// whose first secret insert above failed) has no lti_tool_secrets row yet.
export async function updateLtiToolSecret(toolId, consumerSecret) {
  const { error } = await supabase
    .from('lti_tool_secrets')
    .upsert({ tool_id: toolId, consumer_secret: consumerSecret.trim(), updated_at: new Date().toISOString() })
  if (error) throw error
}

// Blocked outright (not-null FK, default no-action) while any content_
// resources row still references this tool -- surfaced as a plain
// Postgres error message rather than a friendlier pre-check, same as a
// handful of other still-referenced-record deletes in this codebase.
export async function deleteLtiTool(id) {
  const { error } = await supabase.from('lti_tools').delete().eq('id', id)
  if (error) throw error
}

// The resource itself -- no storage_path/external_url/page_content, just a
// pointer at the tool it launches (see content_resources_storage_or_
// external_check). Signing the actual launch happens server-side, on
// demand, via signLtiLaunch below -- this only ever creates the row.
export async function createLtiResource(organisationId, userId, { title, ltiToolId }) {
  const { data, error } = await supabase
    .from('content_resources')
    .insert({ organisation_id: organisationId, type: 'lti', title: title?.trim() || 'LTI tool', lti_tool_id: ltiToolId, created_by: userId })
    .select()
    .single()
  if (error) throw error
  return data
}

// Asks api/xapi/[...path].js's 'lti-launch' route (shares that file's
// serverless function slot -- see its own header comment on why) to build
// a signed OAuth 1.0a launch for this resource. Unlike SCORM/xAPI/cmi5's
// launch, this needs the caller's own Supabase session (not an embedded
// launch token) since the signing endpoint has to independently verify
// the caller actually has access to this resource -- it reads the
// tool's secret with the service role, bypassing RLS entirely, so RLS
// can't do that check for it the way xapi_launch_sessions' own insert
// policy does.
export async function signLtiLaunch(resourceId, courseId = null) {
  const { data: sessionData } = await supabase.auth.getSession()
  const accessToken = sessionData?.session?.access_token
  if (!accessToken) throw new Error('Not signed in.')

  const res = await fetch('/api/xapi/lti-launch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ resourceId, courseId }),
  })
  const body = await res.json()
  if (!res.ok) throw new Error(body.error || 'Could not launch this tool.')
  return body
}
