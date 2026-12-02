import { type BranchDto } from '@cmsr/shared';
export declare function BranchFormDialog({ open, companyId, branch, firstBranch, onClose, onSaved, }: {
    open: boolean;
    companyId: string;
    branch: BranchDto | null;
    /** No branch exists yet: the form starts as the head office (00). */
    firstBranch: boolean;
    onClose: () => void;
    onSaved: (branch: BranchDto) => void;
}): import("react").JSX.Element;
/** The branch form itself, used in the dialog and in the first-run setup. */
export declare function BranchForm({ companyId, branch, firstBranch, onCancel, onSaved, submitLabel, className, stickyFooter, }: {
    companyId: string;
    branch: BranchDto | null;
    firstBranch: boolean;
    onCancel?: () => void;
    onSaved: (branch: BranchDto) => void;
    submitLabel?: string;
    className?: string;
    /** Inside a Drawer: keep the buttons visible at the bottom while the form scrolls. */
    stickyFooter?: boolean;
}): import("react").JSX.Element;
