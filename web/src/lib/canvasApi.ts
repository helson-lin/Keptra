/** REST API client for infinite canvas node coordinates and freeform notes. */

import { apiRequest } from './api'
import type {
  CanvasNodeInput,
  CanvasNote,
  CanvasNoteCreateRequest,
  CanvasNotePatchRequest,
  CanvasStateResponse,
} from './types'

const MAX_NODES_PER_BATCH = 500

export const canvasApi = {
  getCanvas(boardKey = 'all') {
    const sp = new URLSearchParams({ board_key: boardKey || 'all' })
    return apiRequest<CanvasStateResponse>(`/api/canvas?${sp.toString()}`)
  },

  async upsertNodes(boardKey: string, nodes: CanvasNodeInput[]): Promise<{ updated: number }> {
    if (nodes.length === 0) return { updated: 0 }
    let totalUpdated = 0
    for (let i = 0; i < nodes.length; i += MAX_NODES_PER_BATCH) {
      const chunk = nodes.slice(i, i + MAX_NODES_PER_BATCH)
      const res = await apiRequest<{ updated: number }>('/api/canvas/nodes', {
        method: 'PUT',
        body: JSON.stringify({
          board_key: boardKey || 'all',
          nodes: chunk,
        }),
      })
      totalUpdated += res.updated ?? chunk.length
    }
    return { updated: totalUpdated }
  },

  createNote(payload: CanvasNoteCreateRequest) {
    return apiRequest<CanvasNote>('/api/canvas/notes', {
      method: 'POST',
      body: JSON.stringify({
        board_key: payload.board_key || 'all',
        x: payload.x,
        y: payload.y,
        text: payload.text ?? '',
        color: payload.color ?? '#ffffff',
      }),
    })
  },

  updateNote(noteId: string, patch: CanvasNotePatchRequest) {
    return apiRequest<CanvasNote>(`/api/canvas/notes/${encodeURIComponent(noteId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    })
  },

  deleteNote(noteId: string) {
    return apiRequest<{ deleted: boolean; id: string }>(
      `/api/canvas/notes/${encodeURIComponent(noteId)}`,
      { method: 'DELETE' },
    )
  },
}
