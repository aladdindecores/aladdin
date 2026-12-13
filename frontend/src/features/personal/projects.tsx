import { Card } from "@/components/ui/primitives";
import { Input, LabeledField, Select, SubmitButton } from "@/components/ui/controls";
import { cn } from "@/lib/ui/cn";
import { deletePersonalProjectAction, savePersonalProjectAction } from "@/server/actions/personal-projects";
import { loadPersonalProjects, PROJECT_STAGES, SPACE_TYPES, type PersonalProject } from "@/server/queries/personal-projects";

const STAGE: Record<string, [ar: string, en: string]> = {
  planning: ["التخطيط", "Planning"],
  products: ["اختيار المنتجات", "Choosing products"],
  execution: ["التنفيذ", "Execution"],
  delivery: ["التسليم", "Handover"],
  done: ["مكتمل", "Done"],
};
const SPACE: Record<string, [ar: string, en: string]> = {
  apartment: ["شقة", "Apartment"],
  villa: ["فيلا", "Villa"],
  office: ["مكتب", "Office"],
  shop: ["محل", "Shop"],
  other: ["أخرى", "Other"],
};
const pick = (map: typeof STAGE, key: string, ar: boolean) => map[key]?.[ar ? 0 : 1] ?? key;

/** One project's name and its place in the four stages; `done` fills all four. */
export function ProjectProgress({ project, ar }: { project: PersonalProject; ar: boolean }) {
  const reached = Math.max(0, PROJECT_STAGES.indexOf(project.stage as (typeof PROJECT_STAGES)[number]));
  const percent = reached * 25;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-body font-semibold"><bdi>{project.title}</bdi></h3>
        <span className="text-label tabular-nums text-fg-secondary"><bdi dir="ltr">{percent}%</bdi></span>
      </div>
      <p className="text-label text-fg-muted">
        {pick(SPACE, project.space_type, ar)}
        {project.location ? <> · <bdi>{project.location}</bdi></> : null}
        {" · "}{pick(STAGE, project.stage, ar)}
      </p>
      <ol className="grid grid-cols-4 gap-1">
        {PROJECT_STAGES.slice(0, 4).map((stage, index) => (
          <li key={stage} className="flex flex-col gap-1">
            <span className={cn("h-1.5 rounded-pill", index < reached ? "bg-accent-solid" : "bg-surface-2")} />
            <span className={cn("text-label", index === reached ? "font-semibold text-fg" : "text-fg-muted")}>{pick(STAGE, stage, ar)}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function ProjectFields({ project, ar }: { project?: PersonalProject; ar: boolean }) {
  const id = project?.id ?? "new";
  return (
    <div className="grid gap-md tablet:grid-cols-2 desktop:grid-cols-4">
      <LabeledField label={ar ? "اسم المشروع" : "Project name"} htmlFor={`title-${id}`}>
        <Input id={`title-${id}`} name="title" required minLength={2} maxLength={120} defaultValue={project?.title} />
      </LabeledField>
      <LabeledField label={ar ? "نوع المكان" : "Space type"} htmlFor={`space-${id}`}>
        <Select id={`space-${id}`} name="space_type" defaultValue={project?.space_type ?? "apartment"}>
          {SPACE_TYPES.map((v) => <option key={v} value={v}>{pick(SPACE, v, ar)}</option>)}
        </Select>
      </LabeledField>
      <LabeledField label={ar ? "المكان" : "Location"} htmlFor={`location-${id}`} optional={ar ? "اختياري" : "optional"}>
        <Input id={`location-${id}`} name="location" maxLength={120} defaultValue={project?.location ?? ""} />
      </LabeledField>
      <LabeledField label={ar ? "المرحلة" : "Stage"} htmlFor={`stage-${id}`}>
        <Select id={`stage-${id}`} name="stage" defaultValue={project?.stage ?? "planning"}>
          {PROJECT_STAGES.map((v) => <option key={v} value={v}>{pick(STAGE, v, ar)}</option>)}
        </Select>
      </LabeledField>
    </div>
  );
}

export async function PersonalProjects({ ar, failed }: { ar: boolean; failed: boolean }) {
  const projects = await loadPersonalProjects();
  return (
    <>
      {failed ? (
        <p role="alert" className="text-body text-danger">{ar ? "لم يتم الحفظ. راجع البيانات وحاول مرة أخرى." : "Not saved. Check the details and try again."}</p>
      ) : null}

      <Card className="flex flex-col gap-md">
        <h2 className="text-title">{ar ? "مشروع جديد" : "New project"}</h2>
        <form action={savePersonalProjectAction} className="flex flex-col items-start gap-md">
          <div className="w-full"><ProjectFields ar={ar} /></div>
          <SubmitButton variant="accent">{ar ? "إنشاء المشروع" : "Create project"}</SubmitButton>
        </form>
      </Card>

      {projects.map((project) => (
        <Card key={project.id} className="flex flex-col gap-md">
          <ProjectProgress project={project} ar={ar} />
          <details>
            <summary className="cursor-pointer text-label font-medium text-accent">{ar ? "تعديل أو حذف" : "Edit or delete"}</summary>
            <div className="mt-md flex flex-col gap-md">
              <form action={savePersonalProjectAction} className="flex flex-col items-start gap-md">
                <input type="hidden" name="id" value={project.id} />
                <div className="w-full"><ProjectFields project={project} ar={ar} /></div>
                <SubmitButton>{ar ? "حفظ التعديل" : "Save changes"}</SubmitButton>
              </form>
              <details>
                <summary className="cursor-pointer text-label text-danger">{ar ? "حذف المشروع" : "Delete project"}</summary>
                <form action={deletePersonalProjectAction} className="mt-2">
                  <input type="hidden" name="id" value={project.id} />
                  <SubmitButton variant="outline">{ar ? "تأكيد الحذف" : "Confirm delete"}</SubmitButton>
                </form>
              </details>
            </div>
          </details>
        </Card>
      ))}
    </>
  );
}
