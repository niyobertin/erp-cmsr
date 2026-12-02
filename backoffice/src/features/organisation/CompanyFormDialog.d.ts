import { type CompanyDto } from '@cmsr/shared';
/** Create a company, or edit one (company = existing). The TIN is fixed after creation. */
export declare function CompanyFormDialog({ open, company, onClose, onSaved, }: {
    open: boolean;
    company: CompanyDto | null;
    onClose: () => void;
    onSaved: (company: CompanyDto) => void;
}): import("react").JSX.Element;
/** The company form itself, used in the dialog and in the first-run setup. */
export declare function CompanyForm({ company, onCancel, onSaved, submitLabel, className, stickyFooter, }: {
    company: CompanyDto | null;
    onCancel?: () => void;
    onSaved: (company: CompanyDto) => void;
    submitLabel?: string;
    className?: string;
    /** Inside a Drawer: keep the buttons visible at the bottom while the form scrolls. */
    stickyFooter?: boolean;
}): import("react").JSX.Element;
