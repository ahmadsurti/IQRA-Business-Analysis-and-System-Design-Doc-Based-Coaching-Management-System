/** The columns the import understands: the template header, the label the owner sees, and other names a school's own spreadsheet may use. */
export const IMPORT_FIELDS = [
  {
    key: 'name',
    column: 'name',
    label: 'Student name',
    required: true,
    aliases: ['student', 'studentname', 'fullname'],
  },
  {
    key: 'batch',
    column: 'batch',
    label: 'Batch',
    required: true,
    aliases: ['batchname', 'class', 'classname', 'standard', 'std', 'grade'],
  },
  {
    key: 'fatherName',
    column: 'father_name',
    label: "Father's name",
    aliases: ['father', 'fathersname', 'parentname', 'guardianname'],
  },
  {
    key: 'fatherPhone',
    column: 'father_phone',
    label: "Father's phone",
    aliases: [
      'fathermobile',
      'fathercontact',
      'fathersphone',
      'fathersmobile',
      'fathernumber',
      'parentphone',
      'parentmobile',
      'parentcontact',
      'parentnumber',
      'guardianphone',
      'guardianmobile',
      'phone',
      'phonenumber',
      'mobile',
      'mobilenumber',
      'contact',
      'contactnumber',
      'whatsapp',
    ],
  },
  {
    key: 'motherName',
    column: 'mother_name',
    label: "Mother's name",
    aliases: ['mother', 'mothersname'],
  },
  {
    key: 'motherPhone',
    column: 'mother_phone',
    label: "Mother's phone",
    aliases: ['mothermobile', 'mothercontact', 'mothersphone', 'mothersmobile', 'mothernumber'],
  },
  {
    key: 'altPhone',
    column: 'alt_phone',
    label: 'Alternate phone',
    aliases: [
      'alternatephone',
      'alternatenumber',
      'alternatemobile',
      'alternativephone',
      'altmobile',
      'altnumber',
      'otherphone',
      'secondaryphone',
      'emergencyphone',
    ],
  },
  {
    key: 'monthlyFee',
    column: 'monthly_fee',
    label: 'Monthly fee (₹)',
    aliases: ['fee', 'fees', 'monthlyfees', 'feepermonth', 'permonthfee', 'tuitionfee'],
  },
  {
    key: 'joinedOn',
    column: 'joined_on',
    label: 'Joining date',
    aliases: ['joined', 'joiningdate', 'joindate', 'dateofjoining', 'doj', 'admissiondate'],
  },
  { key: 'gender', column: 'gender', label: 'Gender', aliases: ['sex'] },
  { key: 'school', column: 'school', label: 'School', aliases: ['schoolname'] },
  {
    key: 'dob',
    column: 'dob',
    label: 'Date of birth',
    aliases: ['dateofbirth', 'birthdate', 'birthday'],
  },
  { key: 'address', column: 'address', label: 'Address', aliases: ['homeaddress', 'residence'] },
] as const;

export type FieldKey = (typeof IMPORT_FIELDS)[number]['key'];
/** For each field, the index of the CSV column it reads from, or null when the file has none. */
export type Mapping = Record<FieldKey, number | null>;
/** One row as the import endpoints expect it (camelCase `importRowSchema` keys). */
export type ImportPayload = Record<string, string | number | null>;
