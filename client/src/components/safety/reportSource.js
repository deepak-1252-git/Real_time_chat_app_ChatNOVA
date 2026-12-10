const labels = { direct: "Direct message", group: "Group message", comment: "Post comment", post: "Photo post", story: "Story" };
export const reportSourceLabel = source => labels[source] || "Report";

export const contentReportReasons = {
    spam: "Spam", harassment: "Harassment", threat: "Threat of physical harm", impersonation: "Impersonation", other: "Other"
};
