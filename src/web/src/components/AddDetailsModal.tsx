import { useSaveDetails, useUpdateItem } from '@/lib/queryhooks'
import { AddDetailsModalView, type AddDetailsModalProps } from './AddDetailsModalView'

export function AddDetailsModal(props: AddDetailsModalProps) {
  const saveDetails = useSaveDetails()
  const updateItem = useUpdateItem()
  return <AddDetailsModalView {...props}
    saveReferences={input => saveDetails.mutateAsync(input as Parameters<typeof saveDetails.mutateAsync>[0])}
    updateItem={input => updateItem.mutateAsync(input as Parameters<typeof updateItem.mutateAsync>[0])} />
}

export { AddDetailsModalView }
