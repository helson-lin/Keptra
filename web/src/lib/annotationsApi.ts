/** Standalone REST API client for post spatial annotations (/api/posts/{id}/annotations).
 *  Mirrors web/src/lib/api.ts same-origin cookie handling and error parsing. */
import {
  DEFAULT_ANNOTATION_COLOR,
  normalizeAnnotationCoords,
  type AnnotationCreatePayload,
  type AnnotationPatchPayload,
  type MediaAnnotation,
} from './annotations'
import { getApiBaseUrl, getAuthHeaders, getFetchCredentials } from './runtime'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const base = getApiBaseUrl()
  const authHeaders = getAuthHeaders()
  const initHeaders =
    init?.headers && !(init.headers instanceof Headers) && !Array.isArray(init.headers)
      ? (init.headers as Record<string, string>)
      : {}
  const res = await fetch(`${base}${path}`, {
    ...init,
    credentials: init?.credentials ?? getFetchCredentials(),
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders,
      ...initHeaders,
    },
  })
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`
    try {
      const body = await res.json()
      if (body?.detail) {
        detail = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail)
      }
    } catch {
      /* preserve status line */
    }
    throw new Error(detail)
  }
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

export async function listPostAnnotations(
  postId: string,
  signal?: AbortSignal,
): Promise<MediaAnnotation[]> {
  const data = await request<{ annotations?: MediaAnnotation[]; items?: MediaAnnotation[] } | MediaAnnotation[]>(
    `/api/posts/${encodeURIComponent(postId)}/annotations`,
    { method: 'GET', signal },
  )
  if (Array.isArray(data)) return data
  if (Array.isArray(data.annotations)) return data.annotations
  if (Array.isArray(data.items)) return data.items
  return []
}

export async function createPostAnnotation(
  postId: string,
  payload: AnnotationCreatePayload,
): Promise<MediaAnnotation> {
  const normalized = normalizeAnnotationCoords(payload.shape, payload)
  const body = {
    media_position: Math.max(0, Math.floor(payload.media_position || 0)),
    shape: payload.shape,
    x: normalized.x,
    y: normalized.y,
    w: normalized.w,
    h: normalized.h,
    text: (payload.text ?? '').slice(0, 1000),
    color: payload.color || DEFAULT_ANNOTATION_COLOR,
  }
  return request<MediaAnnotation>(
    `/api/posts/${encodeURIComponent(postId)}/annotations`,
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
  )
}

export async function updatePostAnnotation(
  postId: string,
  annId: string,
  patch: AnnotationPatchPayload,
): Promise<MediaAnnotation> {
  const body: AnnotationPatchPayload = {}
  if (patch.media_position !== undefined) {
    body.media_position = Math.max(0, Math.floor(patch.media_position))
  }
  if (patch.shape !== undefined) body.shape = patch.shape
  if (
    patch.x !== undefined ||
    patch.y !== undefined ||
    patch.w !== undefined ||
    patch.h !== undefined
  ) {
    const normalized = normalizeAnnotationCoords(patch.shape ?? 'rect', {
      x: patch.x ?? 0,
      y: patch.y ?? 0,
      w: patch.w ?? 0,
      h: patch.h ?? 0,
    })
    if (patch.x !== undefined) body.x = normalized.x
    if (patch.y !== undefined) body.y = normalized.y
    if (patch.w !== undefined) body.w = normalized.w
    if (patch.h !== undefined) body.h = normalized.h
  }
  if (patch.text !== undefined) body.text = patch.text.slice(0, 1000)
  if (patch.color !== undefined) body.color = patch.color

  return request<MediaAnnotation>(
    `/api/posts/${encodeURIComponent(postId)}/annotations/${encodeURIComponent(annId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(body),
    },
  )
}

export async function deletePostAnnotation(
  postId: string,
  annId: string,
): Promise<{ deleted: boolean; id: string }> {
  return request<{ deleted: boolean; id: string }>(
    `/api/posts/${encodeURIComponent(postId)}/annotations/${encodeURIComponent(annId)}`,
    { method: 'DELETE' },
  )
}

export const annotationsApi = {
  list: listPostAnnotations,
  create: createPostAnnotation,
  update: updatePostAnnotation,
  remove: deletePostAnnotation,
}
