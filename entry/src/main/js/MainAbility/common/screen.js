import brightness from '@system.brightness';

/**
 * 屏幕常亮（@system.brightness.setKeepScreenOn）。
 *
 * FIT 5 Pro 能力检测确认 brightness 5 个方法齐全；该接口只阻止
 * “不活动超时自动息屏”，不会覆盖用户主动熄屏/遮挡息屏。
 * 任何异常都静默降级为系统默认息屏策略。
 */
function apply(on) {
  try {
    brightness.setKeepScreenOn({
      keepScreenOn: on === true,
      success: function () {},
      fail: function () {}
    });
  } catch (err) {
    /* 能力缺失时静默降级 */
  }
}

export default {
  apply: apply
};