'use strict';

/**
 * Hệ thống chống gian lận (Anti-Cheat)
 * Sử dụng Visibility API — không dùng sự kiện blur làm căn cứ duy nhất.
 */
class AntiCheatSystem {
  constructor(options) {
    this.attemptId = options.attemptId;
    this.onViolation = options.onViolation || (() => {});
    this.isActive = false;
    this.violationCount = options.initialViolationCount || 0;
    this.lastTriggerTime = 0;
    this.handleVisibilityChange = this.handleVisibilityChange.bind(this);
    this.handleWindowBlur = this.handleWindowBlur.bind(this);
  }

  start() {
    if (this.isActive) return;
    this.isActive = true;
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    window.addEventListener('blur', this.handleWindowBlur);
  }

  stop() {
    if (!this.isActive) {
      if (!this.isActive) return;
    }
    this.isActive = false;
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    window.removeEventListener('blur', this.handleWindowBlur);
  }

  handleVisibilityChange() {
    if (!this.isActive) return;
    if (document.visibilityState === 'hidden') {
      console.log('Triggering violation: Visibility hidden detected');
      this.triggerViolation('visibility_hidden', 'Chuyển sang tab khác hoặc ẩn trình duyệt.');
    }
  }

  handleWindowBlur() {
    if (!this.isActive) return;
    // Kiểm tra thêm document.hidden vì blur có thể xảy ra khi focus vào developer tools
    if (document.hidden) {
      console.log('Triggering violation: Window blur with hidden detected');
      this.triggerViolation('visibility_hidden', 'Mất tiêu điểm khi tài liệu đã ẩn.');
    }
  }

  async triggerViolation(type, detail) {
    const now = Date.now();
    if (now - this.lastTriggerTime < 1000) return;
    this.lastTriggerTime = now;

    try {
      const data = await Api.post('/api/exam/violation', {
        attemptId: this.attemptId,
        type,
        detail,
        occurredAt: new Date().toISOString(),
      });

      if (data.ok && data.accepted) {
        this.violationCount = data.count || (this.violationCount + 1);
        this.stop();
        this.onViolation({
          violationCount: this.violationCount,
          occurredAt: data.occurredAt,
        });
      }
    } catch (err) {
      console.error('[ANTI_CHEAT_ERROR]', err);
    }
  }
}
