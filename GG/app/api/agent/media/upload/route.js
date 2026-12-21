import { AgentApiError } from '@/lib/agent-api-core';
import { readAgentJson, runAgentAction } from '@/lib/agent-api-http';
import { uploadAgentMedia } from '@/lib/agent-api-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;

// POST /api/agent/media/upload — Cloudinary upload with the site
// watermark (same pipeline as admin/MCP uploads). Accepts multipart
// form-data (file + alt + label) or JSON {imageBase64, contentType, alt,
// label}. Alt text and an honest preview/tested label are mandatory;
// "tested" also needs generationTestedDate + generationTestedTool.
export async function POST(request) {
  return runAgentAction(request, {
    allowedScopes: ['draft'],
    action: 'media.upload',
    actionGroup: 'upload',
    entityType: 'media',
    entityKey: (result) => result.publicId || '',
    endpoint: '/api/agent/media/upload',
    handler: async () => {
      const contentType = request.headers.get('content-type') || '';
      if (contentType.includes('multipart/form-data')) {
        const formData = await request.formData().catch(() => null);
        const file = formData?.get('file');
        if (!formData || !(file instanceof File)) {
          throw new AgentApiError('Choose an image file to upload.', { status: 400, code: 'VALIDATION_FAILED' });
        }
        if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) {
          throw new AgentApiError('Image must be between 1 byte and 3 MB.', { status: 400, code: 'VALIDATION_FAILED' });
        }
        const bytes = Buffer.from(await file.arrayBuffer());
        return uploadAgentMedia({
          imageBase64: bytes.toString('base64'),
          contentType: file.type,
          alt: formData.get('alt'),
          label: formData.get('label'),
          generationTestedDate: formData.get('generationTestedDate'),
          generationTestedTool: formData.get('generationTestedTool'),
        });
      }
      const body = await readAgentJson(request);
      return uploadAgentMedia(body);
    },
  });
}
