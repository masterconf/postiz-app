// MASTERCONF: lets the agent find openly licensed pictures (Openverse:
// Wikimedia Commons, Flickr and other open collections, no API key needed)
// to illustrate a post, then attach one with uploadFromUrlTool.
import { AgentToolInterface } from '@gitroom/nestjs-libraries/chat/agent.tool.interface';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { Injectable } from '@nestjs/common';
import { checkAuth } from '@gitroom/nestjs-libraries/chat/auth.context';

const OPENVERSE_IMAGES_URL = 'https://api.openverse.org/v1/images/';

@Injectable()
export class SearchFreeImagesTool implements AgentToolInterface {
  name = 'searchFreeImagesTool';

  run() {
    return createTool({
      id: 'searchFreeImagesTool',
      description: `Search openly licensed pictures (Creative Commons or public domain, from Wikimedia Commons, Flickr and other open collections through Openverse) to illustrate a post.
Use it when the user asks for a picture of a real subject (a place, a person, an object, an event), or did not provide one and the post would benefit from an image.
Search with a few English keywords describing the subject (translate them if the user writes in another language).
Pick the result that best matches the post, then call uploadFromUrlTool with its url and attach the returned path to the post.
Always credit the picture at the end of the post with its creator and license (for example "Photo: <creator>, <license>"), as the license requires.
Returns { results: [{ url, thumbnail, title, creator, license, attribution, sourcePage, width, height }] } or { error }.`,
      mcp: {
        annotations: {
          title: 'Search Free Images',
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: true,
        },
      },
      inputSchema: z.object({
        query: z
          .string()
          .min(1)
          .describe('A few English keywords describing the picture to find'),
        commercialUse: z
          .boolean()
          .optional()
          .describe(
            'Only return pictures whose license allows commercial use. Defaults to true'
          ),
        limit: z
          .number()
          .int()
          .min(1)
          .max(20)
          .optional()
          .describe('How many results to return, from 1 to 20. Defaults to 8'),
      }),
      outputSchema: z.object({
        results: z
          .array(
            z.object({
              url: z.string(),
              thumbnail: z.string().optional(),
              title: z.string().optional(),
              creator: z.string().optional(),
              license: z.string().optional(),
              attribution: z.string().optional(),
              sourcePage: z.string().optional(),
              width: z.number().optional(),
              height: z.number().optional(),
            })
          )
          .optional(),
        error: z.string().optional(),
      }),
      execute: async (inputData, context) => {
        checkAuth(inputData, context);
        try {
          const params = new URLSearchParams({
            q: inputData.query,
            page_size: String(inputData.limit ?? 8),
            mature: 'false',
          });
          if (inputData.commercialUse !== false) {
            params.set('license_type', 'commercial');
          }

          const response = await fetch(`${OPENVERSE_IMAGES_URL}?${params}`, {
            headers: { Accept: 'application/json' },
            signal: AbortSignal.timeout(15000),
          });
          if (!response.ok) {
            return {
              error: `The image search failed (HTTP ${response.status}), try again with other keywords`,
            };
          }

          const body = (await response.json()) as {
            results?: Array<Record<string, any>>;
          };
          const results = (body.results || [])
            .filter((image) => typeof image.url === 'string')
            .map((image) => ({
              url: image.url as string,
              thumbnail: image.thumbnail || undefined,
              title: image.title || undefined,
              creator: image.creator || undefined,
              license: image.license
                ? `${String(image.license).toUpperCase()} ${
                    image.license_version || ''
                  }`.trim()
                : undefined,
              attribution: image.attribution || undefined,
              sourcePage: image.foreign_landing_url || undefined,
              width: typeof image.width === 'number' ? image.width : undefined,
              height:
                typeof image.height === 'number' ? image.height : undefined,
            }));

          return { results };
        } catch (err) {
          return {
            error: `The image search failed: ${
              err instanceof Error ? err.message : 'unexpected error'
            }`,
          };
        }
      },
    });
  }
}
