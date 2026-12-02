import clsx from 'clsx';
import {
  Building2,
  Check,
  CheckCircle2,
  Cpu,
  GitBranch,
  Info,
  Loader2,
  PartyPopper,
  Rocket,
  ShieldAlert,
  Zap,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiClientError, PERMISSIONS, type CompanyDto, type DeviceDto } from '@cmsr/shared';
import { Can } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { Detail } from '../../components/ui/Field.js';
import { en } from '../../i18n/en.js';
import { useAuth } from '../auth/useAuth.js';
import {
  useBranchDevices,
  useBranches,
  useCompanies,
  useInitializeDevice,
} from '../organisation/api.js';
import { BranchForm } from '../organisation/BranchFormDialog.js';
import { CompanyForm } from '../organisation/CompanyFormDialog.js';
import { DeviceForm } from '../organisation/DeviceFormDialog.js';
import { setupSkip } from './needsSetup.js';
import { useToast } from '../../components/ui/feedback.js';

type Step = 'company' | 'branch' | 'device' | 'done';
const STEPS: { key: Step; icon: typeof Building2 }[] = [
  { key: 'company', icon: Building2 },
  { key: 'branch', icon: GitBranch },
  { key: 'device', icon: Cpu },
  { key: 'done', icon: PartyPopper },
];

/** First-run setup: company → head-office branch → device (+ VSDC initialization) → done. */
export function SetupWizardPage() {
  const companies = useCompanies();
  const { setActiveBranchId } = useAuth();
  const navigate = useNavigate();
  const [step, setStep] = useState<Step | null>(null);
  const [company, setCompany] = useState<CompanyDto | null>(null);
  const [branchId, setBranchId] = useState<string | null>(null);
  const [device, setDevice] = useState<DeviceDto | null>(null);
  const existingDevices = useBranchDevices(step === 'device' ? branchId : null);

  // Resuming: the branch already has a device, so show it instead of asking for a new one.
  useEffect(() => {
    if (!device && existingDevices.data?.[0]) setDevice(existingDevices.data[0]);
  }, [device, existingDevices.data]);

  // Resume where the data stands: an existing company skips step 1.
  useEffect(() => {
    if (step || !companies.data) return;
    const existing = companies.data[0] ?? null;
    setCompany(existing);
    setStep(existing ? 'branch' : 'company');
  }, [companies.data, step]);

  const skip = () => {
    setupSkip.skip();
    navigate('/');
  };

  const index = STEPS.findIndex((item) => item.key === step);

  return (
    <Can
      permission={PERMISSIONS.SETTINGS_MANAGE}
      fallback={<ErrorState message={en.common.forbidden} />}
    >
      <div className="mx-auto max-w-4xl space-y-6">
        <PageHeader
          icon={<Rocket className="h-8 w-8" />}
          title={en.setup.title}
          description={en.setup.intro}
          actions={
            step !== 'done' && (
              <Button variant="ghost" onClick={skip}>
                {en.setup.skip}
              </Button>
            )
          }
        />

        <Card className="p-4">
          <ol className="grid grid-cols-4 gap-2">
            {STEPS.map((item, position) => {
              const Icon = item.icon;
              const complete = position < index;
              const current = position === index;
              return (
                <li
                  key={item.key}
                  className="flex flex-col items-center gap-2 text-center sm:flex-row sm:text-left"
                >
                  <span
                    className={clsx(
                      'flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 transition',
                      complete && 'border-emerald-500 bg-emerald-500 text-white',
                      current && 'border-brand-600 bg-brand-50 text-brand-700',
                      !complete && !current && 'border-slate-200 text-slate-400',
                    )}
                    aria-current={current ? 'step' : undefined}
                  >
                    {complete ? (
                      <Check className="h-5 w-5" aria-hidden />
                    ) : (
                      <Icon className="h-5 w-5" aria-hidden />
                    )}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-xs text-slate-500">
                      {en.setup.stepOf(position + 1, STEPS.length)}
                    </span>
                    <span
                      className={clsx(
                        'block truncate text-sm font-semibold',
                        current ? 'text-slate-900' : 'text-slate-600',
                      )}
                    >
                      {en.setup.steps[item.key]}
                    </span>
                  </span>
                </li>
              );
            })}
          </ol>
        </Card>

        {companies.isLoading && <LoadingState />}
        {companies.isError && <ErrorState onRetry={() => void companies.refetch()} />}

        {step === 'company' && (
          <StepCard title={en.setup.companyTitle} text={en.setup.companyText}>
            <CompanyForm
              company={null}
              submitLabel={en.common.continue}
              onSaved={(saved) => {
                setCompany(saved);
                setStep('branch');
              }}
            />
          </StepCard>
        )}

        {step === 'branch' && company && (
          <BranchStep
            company={company}
            onCreated={(id) => {
              setBranchId(id);
              setActiveBranchId(id);
              setStep('device');
            }}
          />
        )}

        {step === 'device' && branchId && (
          <StepCard
            title={device ? en.setup.initializeTitle : en.setup.deviceTitle}
            text={en.setup.deviceText}
          >
            {device ? (
              <InitializeStep
                device={device}
                onDone={(latest) => {
                  setDevice(latest);
                  setStep('done');
                }}
              />
            ) : (
              <>
                <DeviceForm branchId={branchId} onSaved={setDevice} />
                <div className="mt-3 text-right">
                  <Button variant="ghost" onClick={() => setStep('done')}>
                    {en.setup.skipDevice}
                  </Button>
                </div>
              </>
            )}
          </StepCard>
        )}

        {step === 'done' && (
          <Card className="flex flex-col items-center gap-4 p-10 text-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
              <CheckCircle2 className="h-9 w-9" aria-hidden />
            </span>
            <h2 className="text-xl font-bold text-slate-900">{en.setup.doneTitle}</h2>
            <p className="max-w-lg text-slate-600">{en.setup.doneText}</p>
            {!device?.initialized && (
              <p className="flex max-w-lg items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-left text-sm text-amber-800">
                <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{' '}
                {en.setup.doneDevicePending}
              </p>
            )}
            <div className="flex flex-wrap justify-center gap-3">
              <Button
                variant="secondary"
                onClick={() =>
                  navigate(company ? `/settings/companies/${company.id}` : '/settings/companies')
                }
              >
                {en.setup.toSettings}
              </Button>
              <Button onClick={() => navigate('/')}>{en.setup.toDashboard}</Button>
            </div>
          </Card>
        )}
      </div>
    </Can>
  );
}

function StepCard({
  title,
  text,
  children,
}: {
  title: string;
  text: string;
  children: React.ReactNode;
}) {
  return (
    <Card className="p-6">
      <h2 className="text-lg font-bold text-slate-900">{title}</h2>
      <p className="mb-5 mt-1 text-sm text-slate-600">{text}</p>
      {children}
    </Card>
  );
}

function BranchStep({
  company,
  onCreated,
}: {
  company: CompanyDto;
  onCreated: (branchId: string) => void;
}) {
  const branches = useBranches(company.id);
  const { user } = useAuth();
  // Resuming after a reload: the user already works in one of this company's branches.
  const mine = branches.data?.find((branch) => user?.branchIds.includes(branch.id));
  useEffect(() => {
    if (mine) onCreated(mine.id);
  }, [mine, onCreated]);

  if (branches.isLoading || mine) return <LoadingState />;
  if (branches.isError) return <ErrorState onRetry={() => void branches.refetch()} />;

  // Someone else already set this company up: this user cannot assign themselves (Users is CMSR-24).
  if (branches.data && branches.data.length > 0) {
    return (
      <StepCard title={en.setup.branchTitle} text={en.setup.branchExists(company.legalName)}>
        <Link
          to={`/settings/companies/${company.id}`}
          className="text-sm font-semibold text-brand-600 hover:underline"
        >
          {en.setup.toSettings}
        </Link>
      </StepCard>
    );
  }

  return (
    <StepCard title={en.setup.branchTitle} text={en.setup.branchText}>
      <p className="mb-4 text-sm text-slate-500">
        {company.legalName} · TIN <code>{company.tin}</code>
      </p>
      <BranchForm
        companyId={company.id}
        branch={null}
        firstBranch
        submitLabel={en.common.continue}
        onSaved={(branch) => onCreated(branch.id)}
      />
    </StepCard>
  );
}

function InitializeStep({
  device,
  onDone,
}: {
  device: DeviceDto;
  onDone: (latest: DeviceDto) => void;
}) {
  const initialize = useInitializeDevice(device.id);
  const toast = useToast();
  const result = initialize.data ?? device;
  const failure = initialize.error instanceof ApiClientError ? initialize.error : null;
  const rraCode = (failure?.details as { rraResultCd?: string } | undefined)?.rraResultCd;

  return (
    <div className="space-y-5">
      <dl className="grid gap-4 rounded-xl border border-slate-200 p-4 sm:grid-cols-3">
        <Detail label={en.org.fields.tin} value={device.tin} mono />
        <Detail label={en.branches.fields.bhfId} value={device.bhfId} mono />
        <Detail label={en.devices.fields.deviceSerial} value={device.deviceSerial} mono />
      </dl>

      {result.initialized ? (
        <>
          <dl className="grid gap-4 sm:grid-cols-3">
            <Detail label={en.init.fields.sdcId} value={result.sdcId} mono />
            <Detail label={en.init.fields.mrcNo} value={result.mrcNo} mono />
            <Detail label={en.init.fields.dvcId} value={result.dvcId} mono />
          </dl>
          <div className="text-right">
            <Button onClick={() => onDone(result)}>{en.common.continue}</Button>
          </div>
        </>
      ) : (
        <>
          {failure && (
            <div
              role="alert"
              className="space-y-1.5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
            >
              <p className="flex items-center gap-2 font-semibold">
                <ShieldAlert className="h-4 w-4" aria-hidden /> {en.init.failed}
                {rraCode && <Badge tone="slate">{en.init.rraCode(rraCode)}</Badge>}
              </p>
              <p>{failure.message}</p>
              {en.init.guidance[failure.code] && (
                <p className="text-red-700">{en.init.guidance[failure.code]}</p>
              )}
            </div>
          )}
          <div className="flex flex-wrap justify-end gap-3">
            <Button variant="ghost" onClick={() => onDone(result)}>
              {en.setup.skipDevice}
            </Button>
            <Button
              disabled={initialize.isPending}
              icon={
                initialize.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Zap className="h-4 w-4" />
                )
              }
              onClick={() =>
                initialize.mutate(undefined, { onSuccess: () => toast.success(en.init.success) })
              }
            >
              {initialize.isPending ? en.init.running : en.init.button}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
