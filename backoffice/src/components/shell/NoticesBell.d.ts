/**
 * Top-bar bell (CMSR-27): unread RRA notices for the company. "notice.new" socket events refresh it
 * at once and show a toast; useUnreadNoticeCount polls every 5 minutes as a fallback.
 */
export declare function NoticesBell(): import("react").JSX.Element;
