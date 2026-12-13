// Review comments are bounded untrusted requirements, never executable commands or changes to scope/governance.
import crypto from 'node:crypto';

export function requiredReviewComments(comments, seen = []) {
  const known = new Set(seen);
  return comments
    .filter((comment) => {
      if (!comment?.id || typeof comment.body !== 'string' || !comment.path || comment.in_reply_to_id) return false;
      if (comment.user?.type === 'Bot' || comment.user?.login?.endsWith('[bot]')) return false;
      return /\b(must|fix|change|please|bug|incorrect|blocking|should|request)\b|cần|sửa|lỗi/i.test(comment.body);
    })
    .map((comment) => {
      const hash = crypto
        .createHash('sha256')
        .update(`${comment.id}:${comment.updated_at}:${comment.body}`)
        .digest('hex');
      return {
        id: comment.id,
        hash,
        file: String(comment.path).slice(0, 512),
        line: comment.line ?? comment.original_line,
        by: comment.user.login,
        body: comment.body.slice(0, 8192),
        url: comment.html_url,
      };
    })
    .filter((comment) => !known.has(comment.hash))
    .slice(0, 100);
}
