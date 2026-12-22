/**
 * Exact client-mandated resolution notification messages & deep-link CTAs
 * from the 25 November Master Release Specification.
 */
export const REPORT_NOTIFICATION_TEMPLATES = {
  missing_course: {
    notificationType: "report_missing_course_resolved",
    message:
      "Great news! Your missing club or course has been added to the Heathland Links database. As always, we appreciate your time in helping the Heathland Links database grow and improving yours and other users' experience. See you on the course soon! The Heathland Links team.",
    ctaLabel: "Go to club/course now",
    buildTargetPath: ({ resolvedCourseId }) =>
      resolvedCourseId ? `/course/${resolvedCourseId}` : null,
  },
  missing_club: {
    notificationType: "report_missing_club_resolved",
    message:
      "Great news! Your missing golf club has been added to the Heathland Links database. As always, we appreciate your time in helping the Heathland Links database grow and improving yours and other users' experience. See you on the course soon! The Heathland Links team.",
    ctaLabel: "Update your club memberships",
    buildTargetPath: () => "/profile/edit-memberships",
  },
  app_issue: {
    notificationType: "report_app_issue_resolved",
    message:
      "Great news! Your reported issue has been resolved and was updated in the most recent release. Please make sure you have downloaded the most recent update in your relevant App Store. As always, thank you for your support in helping us continue to improve the Heathland Links app and user experience. See you on the course soon! The Heathland Links team.",
    ctaLabel: null,
    buildTargetPath: () => null,
  },
};

export function buildReportNotification(reportType, { resolvedCourseId = null } = {}) {
  const tpl = REPORT_NOTIFICATION_TEMPLATES[reportType];
  if (!tpl) {
    throw new Error(`Unsupported report_type: ${reportType}`);
  }
  return {
    notificationType: tpl.notificationType,
    message: tpl.message,
    ctaLabel: tpl.ctaLabel,
    targetPath: tpl.buildTargetPath({ resolvedCourseId }),
  };
}

/**
 * Inserts an idempotent resolution notification into `notifications` (if reporter_user_id is present).
 */
export async function dispatchReportResolutionNotification(tx, report, { resolvedCourseId = null } = {}) {
  if (!report.reporter_user_id) return null;

  const payload = buildReportNotification(report.report_type, { resolvedCourseId });
  const eventKey = `user_report_resolved:${report.id}`;
  const metadata = {
    report_id: report.id,
    report_type: report.report_type,
    course_id: resolvedCourseId || null,
    cta_label: payload.ctaLabel,
    target_path: payload.targetPath,
  };

  const inserted = await tx(
    `INSERT INTO notifications (
       user_id, from_user_id, notification_type, message,
       course_id, cta_label, target_path, event_key, metadata
     ) VALUES ($1, NULL, $2, $3, $4, $5, $6, $7, $8::jsonb)
     ON CONFLICT (event_key) WHERE event_key LIKE 'user_report_resolved:%' DO NOTHING
     RETURNING id, notification_type, message, cta_label, target_path`,
    [
      report.reporter_user_id,
      payload.notificationType,
      payload.message,
      resolvedCourseId || null,
      payload.ctaLabel,
      payload.targetPath,
      eventKey,
      JSON.stringify(metadata),
    ],
  );

  return inserted[0] || null;
}
