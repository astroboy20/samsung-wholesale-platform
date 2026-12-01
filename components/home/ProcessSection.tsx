import { FadeUp, StaggerList, StaggerItem } from '@/components/motion'
import { Photo } from '@/components/ui/Photo'
import { media } from '@/lib/media'

const steps = [
  ['01', 'Browse stock',        'Review models, storage and prices.'],
  ['02', 'Submit requirements', 'Single model or a mixed batch — your choice.'],
  ['03', 'Receive a quotation', 'Confirmed availability, pricing and details.'],
  ['04', 'Agree the order',     'Review and confirm before anything is committed.'],
  ['05', 'Arrange fulfilment',  'Delivery confirmed for the agreed stock.'],
]

export function ProcessSection() {
  return (
    <FadeUp className="process-section">
      <div className="wrap process-grid">
        <FadeUp className="process-heading">
          <h2>From browse<br />to fulfilment.</h2>
          <div className="process-photo">
            <Photo src={media.editorial.workspace} alt="Workspace" sizes="(max-width: 760px) 90vw, 35vw" />
          </div>
        </FadeUp>
        <StaggerList className="steps">
          {steps.map(([n, title, text]) => (
            <StaggerItem key={n}>
              <div className="step">
                <span>{n}</span>
                <div><h3>{title}</h3><p>{text}</p></div>
              </div>
            </StaggerItem>
          ))}
        </StaggerList>
      </div>
    </FadeUp>
  )
}
