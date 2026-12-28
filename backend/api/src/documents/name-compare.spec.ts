import { compareNames, type NameReason, type NameVerdict } from './name-compare';

/** Every name here is made up. [on the document, on the application] */
type Row = [string, string];

const passes = ([doc, app]: Row) => compareNames(doc, app).passes;

describe('compareNames: the same person passes', () => {
  const rows: Array<[NameVerdict, NameReason, Row]> = [
    ['SAME', 'exact', ['SONAL  KUMARI ORAON', 'Sonal Kumari Oraon']],
    ['SAME', 'exact', ['Smt. Asha Verma', 'Asha Verma']],
    ['SAME', 'exact', ['Omprakash Dhurve', 'Om Prakash Dhurve']],
    ['SAME', 'exact', ['ASHA DSOUZA', "Asha D'Souza"]],
    ['SAME', 'word_order', ['VERMA ASHA RAJESH', 'Asha Rajesh Verma']],
    ['SAME', 'middle_missing', ['Asha Verma', 'Asha Rajesh Verma']],
    ['SAME', 'middle_missing', ['Asha Rajesh Verma', 'Asha Verma']],
    ['SAME', 'middle_missing', ['Verma Asha', 'Asha Rajesh Verma']],
    ['SAME', 'middle_missing', ['Radha Bai Gaikwad', 'Radhabai Vitthal Gaikwad']],
    ['LIKELY', 'surname_missing', ['Asha Rajesh', 'Asha Rajesh Verma']],
    ['LIKELY', 'initials', ['Kumari Sonal K. Oraon', 'Sonal Kumari Oraon']],
    ['LIKELY', 'initials', ['Kandasamy Selvan', 'K. Selvan']],
    ['LIKELY', 'spelling', ['Lakshmi Varma', 'Laxmi Verma']],
    ['LIKELY', 'spelling', ['Mohd. Ali', 'Mohammed Ali']],
    ['LIKELY', 'spelling', ['Durga Uraon', 'Durga Oraon']],
    ['LIKELY', 'spelling', ['Sunita Deshmuk', 'Sunita Ashok Deshmukh']],
  ];
  it.each(rows)('%s (%s): %p', (verdict, reason, [doc, app]) => {
    expect(compareNames(doc, app)).toEqual({ verdict, reason, passes: true });
  });

  it('digits and letter shapes the reader mixes up', () => {
    expect(passes(['Sonal Kumarl 0raon', 'Sonal Kumari Oraon'])).toBe(true);
    expect(passes(['Kornal Verma', 'Komal Verma'])).toBe(true);
  });

  it.each<Row>([
    ['आशा वर्मा', 'Asha Rajesh Verma'],
    ['कु. आशा राजेश वर्मा', 'Asha Rajesh Verma'],
    ['वर्मा आशा राजेश', 'Asha Rajesh Verma'],
    ['ज्योति लकड़ा', 'Jyoti Lakda'],
    ['ज्ञानेश्वर काळे', 'Dnyaneshwar Kale'],
    ['लक्ष्मी देवी', 'Laxmi Devi'],
    ['प्रियंका उरांव', 'Priyanka Oraon'],
    ['मोहम्मद अली', 'Mohammed Ali'],
    ['ANITA KUMARI / अनिता कुमारी', 'Anita Kumari'],
  ])('Devanagari: %s is %s', (doc, app) => {
    expect(passes([doc, app])).toBe(true);
  });

  it('a shared first word (Mohammed, Syed) may be left out', () => {
    expect(passes(['Asif Ali', 'Syed Asif Ali'])).toBe(true);
    expect(passes(['Md Asif Ali', 'Asif Ali'])).toBe(true);
  });

  it('the relative after "d/o" is not the holder', () => {
    expect(passes(['Asha Verma D/O Rajesh Verma', 'Asha Rajesh Verma'])).toBe(true);
    expect(passes(['Asha d/o Rajesh Verma', 'Asha Rajesh Verma'])).toBe(true);
    expect(passes(['Rohan Verma s/o Asha Verma', 'Asha Verma'])).toBe(false);
  });
});

describe('compareNames: another person never passes', () => {
  it.each<[NameReason, Row]>([
    ['parent_name', ['Rajesh Verma', 'Asha Rajesh Verma']],
    ['parent_name', ['Shri VERMA RAJESH', 'Asha Rajesh Verma']],
    ['parent_name', ['राजेश वर्मा', 'Asha Rajesh Verma']],
    ['same_family', ['Neha Rajesh Verma', 'Asha Rajesh Verma']],
    ['same_family', ['Sunanda Verma', 'Asha Rajesh Verma']],
    ['same_family', ['R. D. Verma', 'Asha Dinesh Verma']],
    ['other_person', ['Rahul Bage', 'Sonal Kumari Oraon']],
  ])('%s: %p', (reason, [doc, app]) => {
    expect(compareNames(doc, app)).toEqual({ verdict: 'DIFFERENT', reason, passes: false });
  });

  it.each<Row>([
    // One letter apart, two different names.
    ['Usha Rajesh Verma', 'Asha Rajesh Verma'],
    ['Arif Ali Khan', 'Asif Ali Khan'],
    ['Salma Rauf Khan', 'Saima Rauf Khan'],
    ['Kamala Bhoir', 'Kamal Bhoir'],
    ['Vijaya Mesram', 'Jaya Mesram'],
    ['Ramesh Netam', 'Ram Netam'],
    ['करण पवार', 'Kiran Pawar'],
    ['नीलेश पवार', 'Nitesh Pawar'],
    // Mohammed is not the own name when another follows it.
    ['Mohammed Arif Ali', 'Mohammed Asif Ali'],
    ['Mohammed Ali', 'Mohammed Asif Ali'],
  ])('%s is not %s', (doc, app) => {
    expect(passes([doc, app])).toBe(false);
  });
});

describe('compareNames: too little or conflicting goes to the officer', () => {
  it.each<[NameVerdict, NameReason, Row]>([
    ['LIKELY', 'own_name_initial', ['Smt. S. K. Oraon', 'Sonal Kumari Oraon']],
    ['UNCLEAR', 'own_name_initial', ['A. Verma', 'Asha Rajesh Verma']],
    ['UNCLEAR', 'one_word', ['Asha', 'Asha Rajesh Verma']],
    ['UNCLEAR', 'one_word', ['Verma', 'Asha Rajesh Verma']],
    ['UNCLEAR', 'middle_differs', ['Asha Suresh Verma', 'Asha Rajesh Verma']],
    ['UNCLEAR', 'middle_differs', ['Rahul Vijay Mane', 'Vijay Rahul Mane']],
    ['UNCLEAR', 'middle_differs', ['Smita Neha Verma', 'Neha Verma']],
    ['UNCLEAR', 'surname_differs', ['Asha Rohan Kulkarni', 'Asha Rajesh Verma']],
    ['UNCLEAR', 'surname_differs', ['Sunita Patel', 'Sunita Patil']],
    ['UNCLEAR', 'no_name', ['12345', 'Asha Verma']],
    ['UNCLEAR', 'no_name', ['Asha Verma', '']],
  ])('%s %s: %p', (verdict, reason, [doc, app]) => {
    expect(compareNames(doc, app)).toEqual({ verdict, reason, passes: false });
  });
});
