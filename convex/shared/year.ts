/** The years an item can have: the server enforces this, the forms check it first. */
export const isYear = (value: number) => Number.isSafeInteger(value) && value >= -3000 && value <= 2100

export const YEAR_PROBLEM = 'Year must be a whole number from -3000 to 2100'
