//
//  AddGoalViewController.swift
//  FinaTrack
//
//  Created by Wyclef Tavasi on 25/06/2025.
//

import UIKit

protocol AddGoalViewControllerDelegate: AnyObject {
    func didAddGoal()
}

class AddGoalViewController: UIViewController {

    @IBOutlet weak var goalTextField: UITextField!
    weak var delegate: AddGoalViewControllerDelegate?

    override func viewDidLoad() {
        super.viewDidLoad()
    }

    @IBAction func saveGoalTapped(_ sender: UIButton) {
        guard let goalText = goalTextField.text, !goalText.isEmpty else {
            showAlert(message: "Please enter a goal.")
            return
        }

        let newGoal = Goal(title: goalText)
        GoalDataManager.shared.addGoal(newGoal)
        delegate?.didAddGoal()
        navigationController?.popViewController(animated: true)
    }

    private func showAlert(message: String) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default))
        present(alert, animated: true)
    }
}
