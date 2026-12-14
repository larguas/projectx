/**
 * Annotations de séance — portage mobile de la partie `sessionApi.ts` du
 * frontend (`/home/larguema/projectx/frontend/src/features/sessions/`).
 *
 * Endpoints : liste paginée (tri serveur par `offset_ms`), création, mise à
 * jour partielle, suppression. Autorisées pendant `recording` et après
 * `completed`, jamais pour `cancelled` (le backend reste l'autorité : 403/409
 * gérés proprement côté UI).
 */

import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import { api, ApiError, toApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import type { components } from '@/api/schema';

type Schemas = components['schemas'];

/** Annotation (contrat généré) — `author` jamais exposé. */
export type Annotation = Schemas['Annotation'];
/** Type d'annotation (7 valeurs backend). */
export type AnnotationKind = Schemas['KindEnum'];
/** Liste paginée des annotations d'une séance. */
export type PaginatedAnnotationList = Schemas['PaginatedAnnotationList'];

/** Corps de création (schéma généré). */
export type AnnotationCreateRequest = Schemas['AnnotationCreateRequest'];
/** Corps de mise à jour partielle (schéma généré). */
export type AnnotationUpdateRequest = Schemas['PatchedAnnotationUpdateRequest'];

/** Entrée ergonomique de création. */
export interface AnnotationInput {
  kind: AnnotationKind;
  offset_ms: number;
  text?: string;
  metadata?: Record<string, unknown>;
}

type ApiResult<TData> = { data?: TData; error?: unknown; response: Response };

/** Appelle un endpoint et renvoie les données typées. */
async function call<TData>(fn: () => Promise<ApiResult<TData>>): Promise<TData> {
  let result: ApiResult<TData>;
  try {
    result = await fn();
  } catch {
    throw ApiError.network();
  }
  if (!result.response.ok || result.data === undefined) {
    throw toApiError(result.response.status, result.error);
  }
  return result.data;
}

/** Liste paginée des annotations (tri serveur par `offset_ms`). */
export function listAnnotations(sessionId: string, page = 1): Promise<PaginatedAnnotationList> {
  return call(() =>
    api.GET('/api/v1/sessions/{id}/annotations/', {
      params: { path: { id: sessionId }, query: { page } },
    }),
  );
}

/** Crée une annotation (201). Erreurs stables : `validation` (400), `forbidden` (403), `conflict` (409). */
export function createAnnotation(
  sessionId: string,
  input: AnnotationInput,
): Promise<Annotation> {
  const body: AnnotationCreateRequest = {
    kind: input.kind,
    offset_ms: input.offset_ms,
    text: input.text ?? '',
    ...(input.metadata !== undefined ? { metadata: input.metadata } : {}),
  };
  return call(() =>
    api.POST('/api/v1/sessions/{id}/annotations/', {
      params: { path: { id: sessionId } },
      body,
    }),
  );
}

/** Met à jour une annotation (PATCH partiel). */
export function updateAnnotation(
  sessionId: string,
  annotationId: string,
  input: AnnotationUpdateRequest,
): Promise<Annotation> {
  return call(() =>
    api.PATCH('/api/v1/sessions/{id}/annotations/{aid}/', {
      params: { path: { id: sessionId, aid: annotationId } },
      body: input,
    }),
  );
}

/** Supprime une annotation (204). */
export async function deleteAnnotation(sessionId: string, annotationId: string): Promise<void> {
  const { error, response } = await api.DELETE('/api/v1/sessions/{id}/annotations/{aid}/', {
    params: { path: { id: sessionId, aid: annotationId } },
  });
  if (error) throw toApiError(response.status, error);
}

/** Liste paginée en défilement infini (pages ajoutées par TanStack Query). */
export function useAnnotations(sessionId: string) {
  return useInfiniteQuery({
    queryKey: queryKeys.sessionAnnotations(sessionId),
    queryFn: ({ pageParam }) => listAnnotations(sessionId, pageParam),
    initialPageParam: 1,
    getNextPageParam: (last, _all, lastPageParam) =>
      last.next ? lastPageParam + 1 : undefined,
    enabled: Boolean(sessionId),
  });
}

/** Mutations annotations : invalidation systématique de la liste de la séance. */
export function useAnnotationMutations(sessionId: string) {
  const queryClient = useQueryClient();
  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: queryKeys.sessionAnnotations(sessionId) });

  const create = useMutation({
    mutationFn: (input: AnnotationInput) => createAnnotation(sessionId, input),
    onSuccess: invalidate,
  });

  const update = useMutation({
    mutationFn: ({ annotationId, input }: { annotationId: string; input: AnnotationUpdateRequest }) =>
      updateAnnotation(sessionId, annotationId, input),
    onSuccess: invalidate,
  });

  const remove = useMutation({
    mutationFn: (annotationId: string) => deleteAnnotation(sessionId, annotationId),
    onSuccess: invalidate,
  });

  return { create, update, remove };
}